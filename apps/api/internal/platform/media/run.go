package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"time"
)

// run starts one of the two programs: without a shell, with nothing of our environment
// (which has our secrets, and could name a report for ffmpeg to write), and with an end.
// It returns what the program said on stderr.
func (m *Meter) run(ctx context.Context, name string, stdout io.Writer, args ...string) (string, error) {
	path, err := exec.LookPath(name)
	if err != nil {
		return "", fmt.Errorf("media: %w", err)
	}
	limited, cancel := context.WithTimeout(ctx, m.limit)
	defer cancel()
	var said tail
	cmd := exec.CommandContext(limited, path, args...)
	cmd.Env, cmd.Dir = []string{"LC_ALL=C"}, os.TempDir()
	cmd.Stdout, cmd.Stderr = stdout, &said
	cmd.WaitDelay = time.Second // if somebody else still holds the pipes
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("media: %w", err)
	}
	limiting := limitProcess(cmd.Process.Pid, m.limit)
	if limiting != nil {
		_ = cmd.Process.Kill()
	}
	err = cmd.Wait()
	switch {
	case ctx.Err() != nil:
		return "", fmt.Errorf("media: %w", ctx.Err())
	case limited.Err() != nil && err != nil:
		return "", ErrTimeout
	case limiting != nil:
		return "", fmt.Errorf("media: limit %s: %w", name, limiting)
	case err != nil:
		return string(said.b), fmt.Errorf("media: %s: %w", name, err)
	}
	return string(said.b), nil
}

// tail keeps the end of what is written to it.
type tail struct{ b []byte }

func (t *tail) Write(p []byte) (int, error) {
	t.b = append(t.b, p...)
	if over := len(t.b) - errorText; over > 0 {
		t.b = append(t.b[:0], t.b[over:]...)
	}
	return len(p), nil
}

var errTooMuch = errors.New("more output than there can be")
