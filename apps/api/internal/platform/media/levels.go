package media

import (
	"encoding/binary"
	"math"
)

// How silence and an end are judged. Everything is measured against the voice of the same
// file, so that a file that is only recorded more quietly is judged the same.
const (
	window    = 100 // a second: 10 ms each
	silentDB  = -30 // below the voice, that is a pause; the noise of a room lies there
	silentFS  = -70 // dBFS; below this it always is, as for EBU R 128
	stopsDB   = -15 // a voice that fades falls far below this in its last 30 ms
	lastSound = 3   // windows
	// Encoders turn a file down by up to 5 %, so that cut tops do not lie at 1.
	fullScale  = 0.89 // -1 dBFS
	endsWithin = 0.1  // seconds; behind a cut lies no more than the padding of the encoder
)

// levels takes decoded samples (32-bit floats, channels in turn) and keeps the energy of
// each window.
type levels struct {
	rate, channels int
	most           int64 // samples a channel that can come
	n              int64 // values so far, over all channels
	rest           []byte
	sum            []float64 // of the window so far, for each channel
	energy         []float64 // of the loudest channel, for each window
	full           int       // values at full scale
}

func newLevels(rate, channels int, most int64) *levels {
	return &levels{rate: rate, channels: channels, most: most, sum: make([]float64, channels)}
}

func (l *levels) samples() int64 { return l.n / int64(l.channels) }

func (l *levels) ms(samples int64) int64 {
	return int64(math.Round(float64(samples) * 1000 / float64(l.rate)))
}

func (l *levels) Write(p []byte) (int, error) {
	l.rest = append(l.rest, p...)
	b := l.rest
	size := int64(l.rate / window)
	for ; len(b) >= 4; b = b[4:] {
		x := float64(math.Float32frombits(binary.LittleEndian.Uint32(b)))
		if math.IsNaN(x) || math.IsInf(x, 0) {
			x = 0 // no decoder should; one such value would swallow the whole file
		}
		if math.Abs(x) >= fullScale {
			l.full++
		}
		c := int(l.n % int64(l.channels))
		l.sum[c] += x * x
		l.n++
		if c == l.channels-1 && l.samples()%size == 0 {
			l.endWindow(size)
		}
	}
	l.rest = append(l.rest[:0], b...)
	if l.samples() > l.most {
		return 0, errTooMuch
	}
	return len(p), nil
}

func (l *levels) endWindow(size int64) {
	loudest := 0.0
	for c, s := range l.sum {
		loudest = max(loudest, s/float64(size))
		l.sum[c] = 0
	}
	l.energy = append(l.energy, loudest)
}

// sound is where the first and the last sound of a file are, in samples.
type sound struct {
	from, to int64
	pause    int64 // the longest silence between them
	stops    bool  // it does not fade
}

// sound is false if there is only silence. Call it once, after the last sample.
func (l *levels) sound() (sound, bool) {
	size := int64(l.rate / window)
	if left := l.samples() % size; left > 0 {
		l.endWindow(left)
	}
	voice := l.voice()
	if voice == 0 {
		return sound{}, false
	}
	silent := max(voice*power(silentDB), power(silentFS))
	first, last, pause, longest := -1, 0, 0, 0
	for i, e := range l.energy {
		if e < silent {
			pause++
			continue
		}
		if first < 0 {
			first = i
		} else {
			longest = max(longest, pause)
		}
		last, pause = i, 0
	}
	s := sound{from: int64(first) * size, to: min(int64(last+1)*size, l.samples()), pause: int64(longest) * size}
	end := l.energy[max(first, last+1-lastSound) : last+1]
	s.stops = mean(end) > voice*power(stopsDB) && float64(l.samples()-s.to) < endsWithin*float64(l.rate)
	return s, true
}

// voice is the mean energy of what is not a pause, found with the two gates of EBU R 128:
// first all that is no silence, then of that what is no more than 10 dB below its mean.
func (l *levels) voice() float64 {
	gate := power(silentFS)
	var m float64
	for range 2 {
		var loud []float64
		for _, e := range l.energy {
			if e >= gate {
				loud = append(loud, e)
			}
		}
		if len(loud) == 0 {
			return 0
		}
		m = mean(loud)
		gate = max(gate, m/10)
	}
	return m
}

func power(db float64) float64 { return math.Pow(10, db/10) }

func mean(of []float64) float64 {
	sum := 0.0
	for _, x := range of {
		sum += x
	}
	return sum / float64(len(of))
}
