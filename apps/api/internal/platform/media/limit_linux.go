package media

import (
	"errors"
	"time"

	"golang.org/x/sys/unix"
)

// limitProcess holds a program that reads files of strangers to its memory and processor
// time, and to writing no file. It has run for a moment by then, but has hardly begun to read.
func limitProcess(pid int, limit time.Duration) error {
	for what, most := range map[int]uint64{
		unix.RLIMIT_DATA:  memory,
		unix.RLIMIT_CPU:   uint64(limit.Seconds()) + 1,
		unix.RLIMIT_FSIZE: 0, // pipes do not count
		unix.RLIMIT_CORE:  0,
	} {
		err := unix.Prlimit(pid, what, &unix.Rlimit{Cur: most, Max: most}, nil)
		if errors.Is(err, unix.ESRCH) {
			return nil // it is done already
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// hideFromChildren keeps ffmpeg, which runs as the same user, from reading our environment,
// memory and open files under /proc: all the keys of the worker are there. The system gives
// them to root then. Set for the whole process, for good; a program that it starts is not
// hidden itself.
func hideFromChildren() error {
	return unix.Prctl(unix.PR_SET_DUMPABLE, 0, 0, 0, 0)
}
