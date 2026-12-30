//go:build integration

package app_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

type testArgs struct {
	Name string `json:"name"`
}

func (testArgs) Kind() string { return "test" }

// worker is a serve:worker that also knows the job "test".
func worker(a *apptest.App, work func(context.Context, *river.Job[testArgs]) error) (stop func()) {
	return a.Process(queue.Worker, fx.Provide(fx.Annotate(func() queue.Jobs {
		return queue.Jobs{Register: func(w *river.Workers) { river.AddWorker(w, river.WorkFunc(work)) }}
	}, fx.ResultTags(`group:"jobs"`))))
}

func eventually(t *testing.T, what string, done func() bool) {
	t.Helper()
	for range 1000 {
		if done() {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("never: %s", what)
}

// A job goes into the transaction that causes it: with that one it stays or is gone.
func TestJobsBelongToTheTransaction(t *testing.T) {
	a := apptest.Start(t)
	ran := make(chan string, 10)
	worker(a, func(_ context.Context, j *river.Job[testArgs]) error { ran <- j.Args.Name; return nil })
	var client *queue.Client
	a.Process(queue.Module, fx.Populate(&client))

	put := func(name string, end error) {
		err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
			// The queries and the job are in the same transaction.
			if _, err := tx.CreateGroup(t.Context(), sqlcdb.CreateGroupParams{Name: name}); err != nil {
				t.Fatal(err)
			}
			if _, err := client.InsertTx(t.Context(), tx.Pgx, testArgs{name}, nil); err != nil {
				t.Fatal(err)
			}
			return end
		})
		if !errors.Is(err, end) {
			t.Fatal(err)
		}
	}
	put("rolled back", errors.New("no"))
	put("committed", nil)

	select {
	case name := <-ran:
		if name != "committed" {
			t.Errorf("%q ran", name)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("nothing ran")
	}
	select {
	case name := <-ran:
		t.Errorf("%q ran as well", name)
	case <-time.After(time.Second):
	}
	if n := a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'test'`); n != 1 {
		t.Errorf("%d jobs", n)
	}
	if n := a.Count(`SELECT COUNT(*) FROM groups`); n != 1 {
		t.Errorf("%d groups", n)
	}
}

// The cron process queues what is due and leaves the work to a worker. A leader that starts
// later on the same day does not queue it again.
func TestPeriodicJobs(t *testing.T) {
	a := apptest.Start(t)
	jobs := func(state string) int {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'content_check' AND state::TEXT LIKE $1`, state)
	}
	stopCron := a.Process(queue.Cron)
	eventually(t, "cron queues the check", func() bool { return jobs("available") == 1 })
	time.Sleep(time.Second)
	if jobs("available") != 1 {
		t.Error("cron did the job itself")
	}
	stopCron()

	stopWorker := a.Process(queue.Worker)
	eventually(t, "a worker does it", func() bool { return jobs("completed") == 1 })
	stopWorker()

	// A job without that rule comes in the same batch, and shows that the leader has queued.
	a.Process(queue.Worker, fx.Provide(fx.Annotate(func() queue.Jobs {
		return queue.Jobs{
			Register: func(w *river.Workers) {
				river.AddWorker(w, river.WorkFunc(func(context.Context, *river.Job[testArgs]) error { return nil }))
			},
			Periodic: []*river.PeriodicJob{river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return testArgs{"marker"}, nil }, &river.PeriodicJobOpts{RunOnStart: true})},
		}
	}, fx.ResultTags(`group:"jobs"`))))
	eventually(t, "the next leader queues", func() bool { return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'test'`) == 1 })
	if n := jobs("%"); n != 1 {
		t.Errorf("%d checks on one day", n)
	}
}

// Without a cron process, a worker queues them.
func TestAWorkerAloneIsEnough(t *testing.T) {
	a := apptest.Start(t)
	a.Process(queue.Worker)
	eventually(t, "the check is done", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'content_check' AND state = 'completed'`) == 1
	})
}

func TestStoppingLetsAJobEnd(t *testing.T) {
	a := apptest.Start(t)
	started, stopping := make(chan struct{}), make(chan struct{})
	stop := worker(a, func(ctx context.Context, _ *river.Job[testArgs]) error {
		close(started)
		<-stopping
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond): // the rest of the work
			return nil
		}
	})
	var client *queue.Client
	a.Process(queue.Module, fx.Populate(&client))
	if _, err := client.Insert(t.Context(), testArgs{"long"}, nil); err != nil {
		t.Fatal(err)
	}
	<-started
	close(stopping)
	stop()
	if n := a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'test' AND state = 'completed'`); n != 1 {
		t.Error("the job was cut off")
	}
}
