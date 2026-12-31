package queue

import "github.com/riverqueue/river"

// Jobs is what one module gives to the queue, through the fx group "jobs".
type Jobs struct {
	Register func(*river.Workers)
	Periodic []*river.PeriodicJob
}
