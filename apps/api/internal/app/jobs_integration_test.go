//go:build integration

package app_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/app"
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
	a.Process(fx.Populate(&client))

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
	a.Process(fx.Populate(&client))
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

// What does not end in time is told to, and the next worker does it again. It is no failure.
func TestStoppingPutsBackWhatDoesNotEnd(t *testing.T) {
	a := apptest.Start(t)
	started := make(chan struct{})
	stop := worker(a, func(ctx context.Context, _ *river.Job[testArgs]) error {
		close(started)
		<-ctx.Done()
		return ctx.Err()
	})
	var client *queue.Client
	a.Process(fx.Populate(&client))
	if _, err := client.Insert(t.Context(), testArgs{"endless"}, nil); err != nil {
		t.Fatal(err)
	}
	<-started
	began := time.Now()
	stop()
	if took := time.Since(began); took < queue.SoftStop || took > queue.SoftStop+queue.StopMargin {
		t.Errorf("stopped after %s", took)
	}
	if n := a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'test' AND state = 'available' AND attempt = 0`); n != 1 {
		t.Errorf("not put back: %v", a.Rows(`SELECT state::TEXT, attempt::TEXT FROM river_job WHERE kind = 'test'`))
	}
}

// A killed worker leaves its jobs marked as running.
func TestAJobOfAKilledWorkerIsRescued(t *testing.T) {
	a := apptest.Start(t)
	a.StopWorker()
	var client *queue.Client
	a.Process(fx.Populate(&client))
	for name, minutes := range map[string]int{"lost": 11, "at work": 8} {
		job, err := client.Insert(t.Context(), testArgs{name}, nil)
		if err != nil {
			t.Fatal(err)
		}
		a.Exec(`UPDATE river_job SET state = 'running', attempt = 1, attempted_at = NOW() - make_interval(mins => $2), attempted_by = '{gone}' WHERE id = $1`, job.Job.ID, minutes)
	}
	ran := make(chan string, 10)
	worker(a, func(ctx context.Context, j *river.Job[testArgs]) error {
		if end, ok := ctx.Deadline(); !ok || time.Until(end) > queue.LongestJob {
			t.Errorf("may run until %s", end)
		}
		ran <- j.Args.Name
		return nil
	})
	select {
	case name := <-ran:
		if name != "lost" {
			t.Errorf("%q was taken from a worker that may still be at it", name)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("nobody took it")
	}
	eventually(t, "the lost one is done, the other left alone", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'test' AND state = 'running'`) == 1
	})
}

// serve:worker and serve:cron as they are, with all they need: cron queues the check, and the
// worker does it.
func TestTheRealProcesses(t *testing.T) {
	a := startWithText(t)
	a.StopWorker()
	nats, err := testcontainers.Run(t.Context(), "nats:2.15-alpine", testcontainers.WithCmd("-js"),
		testcontainers.WithExposedPorts("4222/tcp"), testcontainers.WithWaitStrategy(wait.ForListeningPort("4222/tcp")))
	testcontainers.CleanupContainer(t, nats)
	if err != nil {
		t.Fatal(err)
	}
	address, err := nats.PortEndpoint(t.Context(), "4222/tcp", "nats")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("NATS_URL", address)
	start := func(graph fx.Option) (stop func()) {
		program := fx.New(graph, fx.NopLogger)
		if program.StopTimeout() <= queue.SoftStop || program.StopTimeout() >= 30*time.Second {
			t.Errorf("may take %s to stop", program.StopTimeout())
		}
		if err := program.Start(t.Context()); err != nil {
			t.Fatal(err)
		}
		stop = sync.OnceFunc(func() {
			if err := program.Stop(context.Background()); err != nil {
				t.Error(err)
			}
		})
		t.Cleanup(stop)
		return stop
	}
	jobs := func(state string) func() bool {
		return func() bool {
			return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'content_check' AND state::TEXT = $1`, state) == 1
		}
	}
	a.Exec(`UPDATE arabic_sources SET checked_at = '2020-01-01'`)
	stopCron := start(app.CronApp)
	eventually(t, "cron queues the check", jobs("available"))
	stopCron()
	start(app.WorkerApp)
	eventually(t, "the worker does it", jobs("completed"))
	if n := a.Count(`SELECT COUNT(*) FROM arabic_sources WHERE checked_at > NOW() - INTERVAL '5 minutes'`); n != 1 {
		t.Error("the job was done, and nothing was checked")
	}
}

// PRV-5: River keeps errors for days, so they name nobody.
func TestTheErrorOfAJobNamesNobody(t *testing.T) {
	a := apptest.Start(t)
	worker(a, func(context.Context, *river.Job[testArgs]) error {
		return errors.New("no file 5ef3ad5d-3a3a-492a-a901-adb8adc100a4 for amina@b.test")
	})
	var client *queue.Client
	a.Process(fx.Populate(&client))
	if _, err := client.Insert(t.Context(), testArgs{"fails"}, &river.InsertOpts{MaxAttempts: 1}); err != nil {
		t.Fatal(err)
	}
	eventually(t, "it has failed", func() bool { return a.Count(`SELECT COUNT(*) FROM river_job WHERE state = 'discarded'`) == 1 })
	if kept := a.Rows(`SELECT errors[1] ->> 'error' FROM river_job WHERE kind = 'test'`)[0][0]; kept != "no file (…) for (…)" {
		t.Error(kept)
	}
}
