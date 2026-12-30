package mailer

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"go.uber.org/fx"
)

const sendTimeout = 30 * time.Second

// Outbox sends a mail after the answer is given. Neither the time that sending takes nor
// its failure may tell a caller whether an address has an account (accounts.md).
//
// A mail that cannot be sent is logged and lost. That is enough where people can ask for
// it again. What must arrive belongs into a River job.
type Outbox struct {
	mail    Mailer
	log     *slog.Logger
	pending sync.WaitGroup
}

// NewOutbox is the fx constructor. A shutdown waits for what is being sent.
func NewOutbox(lc fx.Lifecycle, mail Mailer, log *slog.Logger) *Outbox {
	o := &Outbox{mail: mail, log: log.With("subsystem", "outbox")}
	lc.Append(fx.Hook{OnStop: func(ctx context.Context) error {
		done := make(chan struct{})
		go func() { o.pending.Wait(); close(done) }()
		select {
		case <-done:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}})
	return o
}

// Send returns at once.
func (o *Outbox) Send(ctx context.Context, m Mail) {
	// The request is over before the mail is out.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), sendTimeout)
	o.pending.Go(func() {
		defer cancel()
		if err := o.mail.Send(ctx, m); err != nil {
			o.log.Error("mail was not sent", "subject", m.Subject, "err", err)
		}
	})
}
