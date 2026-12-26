package agent

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/state"
	"github.com/aiturn/everyup/agent/internal/webclient"
)

const (
	logBatchLines = 1000
	logBatchBytes = 1 << 20
	logScanLines  = 5000
	// A followed line waits this long for more of its container, and then up to logSendInterval for the
	// lines of other containers.
	logFlushDelay   = time.Second
	logSendInterval = time.Second
	// Web takes 600 requests a minute from one key, and traces, metrics and state use the same key. This
	// leaves logs at most 240 of them.
	logRequestInterval = 250 * time.Millisecond
	// At most one save of the log cursors in this time, however many containers write logs.
	logCursorSaveInterval = 2 * time.Second
	// While Web does not answer, a followed batch is resent this long. After that the log is read again
	// from its cursor once Web is back.
	logRetryWindow = time.Minute
	logRetryDelay  = 5 * time.Second
	// The most lines written between reading a log and following it.
	logFollowTail    = 1000
	logSilentTimeout = 5 * time.Second
)

var (
	errLogScanLimit = errors.New("log scan limit reached")
	errLogGap       = errors.New("followed log starts after the last delivered line")
	errLogSilent    = errors.New("followed log does not show its last line")
)

type logFollower struct {
	target discovery.Target
	stop   context.CancelFunc
}

// startDockerLogCollector follows the log of every running container, so that the last lines are read
// before a container is removed. The returned channel closes when deliveries in progress have ended
// and their cursors are saved.
func (a *Agent) startDockerLogCollector(ctx context.Context) <-chan struct{} {
	finished := make(chan struct{})
	if !a.cfg.DockerLogsEnabled || a.docker == nil || a.web == nil || !a.web.Enabled() {
		close(finished)
		return finished
	}
	wake := make(chan struct{}, 1)
	signal := func() { notify(wake) }
	go a.watchContainerStarts(ctx, signal)
	go a.saveLogCursors(ctx)
	stopSending := make(chan struct{})
	go a.sendFollowedLogs(ctx, stopSending)
	go func() {
		defer close(finished)
		var mu sync.Mutex
		var running sync.WaitGroup
		followers := make(map[string]logFollower)
		// Reading what a log already holds costs Docker a pass over the file: a few at a time.
		reads := make(chan struct{}, 4)
		ticker := time.NewTicker(a.cfg.CheckInterval)
		defer ticker.Stop()
		for all := true; ctx.Err() == nil; {
			for _, target := range a.targets(ctx) {
				if target.ID == "" || strings.HasPrefix(target.ID, "env:") {
					continue
				}
				mu.Lock()
				follower, exists := followers[target.ID]
				if exists && (targetKey(follower.target) != targetKey(target) || follower.target.ServiceName != target.ServiceName) {
					follower.stop() // renamed: it starts again under the new name
				}
				if exists || !all && target.State != "running" {
					mu.Unlock()
					continue
				}
				followCtx, stop := context.WithCancel(ctx)
				followers[target.ID] = logFollower{target: target, stop: stop}
				mu.Unlock()
				running.Add(1)
				go func() {
					defer running.Done()
					a.collectContainerLogs(followCtx, target, reads)
					stop()
					mu.Lock()
					delete(followers, target.ID)
					mu.Unlock()
					if target.State == "running" {
						signal() // it may have started again in the meantime
					}
				}()
			}
			select {
			case <-ctx.Done():
			case <-ticker.C:
				all = true
			case <-wake:
				all = false
			}
		}
		running.Wait()
		close(stopSending)
		_ = a.saveState()
	}()
	return finished
}

func notify(channel chan struct{}) {
	select {
	case channel <- struct{}{}:
	default:
	}
}

func pause(ctx context.Context, wait time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(wait):
	}
}

// watchContainerStarts reports container starts. Without it, a new container is found by the next check.
func (a *Agent) watchContainerStarts(ctx context.Context, started func()) {
	last := ""
	for ctx.Err() == nil {
		opened := time.Now()
		if err := a.docker.WatchStarts(ctx, started); err != nil && err.Error() != last && ctx.Err() == nil {
			last = err.Error()
			log.Printf("docker event stream ended: %v", err)
		}
		if time.Since(opened) < logRetryDelay {
			pause(ctx, logRetryDelay)
		}
	}
}

func (a *Agent) saveLogCursors(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-a.cursorDirty:
		}
		err := a.saveState()
		pause(ctx, logCursorSaveInterval)
		if err != nil {
			notify(a.cursorDirty)
		}
	}
}

// collectContainerLogs delivers what the container has written and then follows it until it stops.
func (a *Agent) collectContainerLogs(ctx context.Context, target discovery.Target, reads chan struct{}) {
	failed := func(err error) {
		if ctx.Err() == nil && !errors.Is(err, discovery.ErrContainerGone) {
			log.Printf("docker log delivery failed: service=%s container=%s err=%v", target.ServiceName, target.ID, err)
			pause(ctx, a.cfg.CheckInterval)
		}
	}
	a.mu.Lock()
	cursor, known := a.logCursors[target.ID]
	if !known && !a.logsSince.IsZero() && target.CreatedAt.After(a.logsSince) {
		// Created while this collector runs: every line is new, not only the initial tail.
		cursor = state.LogCursor{At: target.CreatedAt}
		a.logCursors[target.ID] = cursor
	}
	a.mu.Unlock()
	// Such a container may be gone in a moment, and following it reads the log from the start anyway.
	skipRead := !known && !cursor.At.IsZero() && target.State == "running"
	for tail := logFollowTail; ctx.Err() == nil; {
		for !skipRead {
			select {
			case <-ctx.Done():
				return
			case reads <- struct{}{}:
			}
			err := a.forwardContainerLogs(ctx, target)
			<-reads
			if errors.Is(err, errLogScanLimit) {
				continue // other containers get their turn in between
			}
			if err != nil {
				failed(err)
				return
			}
			break
		}
		skipRead = false
		if target.State != "running" {
			return
		}
		opened := time.Now()
		err := a.followContainerLogs(ctx, target, tail)
		switch {
		case errors.Is(err, errLogGap):
			tail = min(tail*10, logFollowTail)
		case errors.Is(err, errLogSilent) && tail > 1:
			tail /= 10 // the tail crosses a damaged record
		case err != nil && !errors.Is(err, errLogSilent):
			failed(err)
			return
		default:
			if time.Since(opened) < logRetryDelay {
				pause(ctx, logRetryDelay) // a container that restarts in a loop
			}
			return
		}
	}
}

// followContainerLogs delivers new lines until the container stops.
func (a *Agent) followContainerLogs(ctx context.Context, target discovery.Target, tail int) error {
	delivery := a.newLogDelivery(target, a.advanceLogCursor)
	known := delivery.start.Count > 0
	if !known {
		tail = 0 // no line to recognize in a tail
	}
	streamCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	lines := make(chan discovery.DockerLogLine)
	var streamErr error
	go func() {
		defer close(lines)
		streamErr = a.docker.FollowLogs(streamCtx, target.ID, delivery.start.At, tail, func(line discovery.DockerLogLine) error {
			select {
			case lines <- line:
				return nil
			case <-streamCtx.Done():
				return streamCtx.Err()
			}
		})
	}()
	var silent, due <-chan time.Time
	if known && tail > 1 {
		silent = time.After(logSilentTimeout)
	}
	first := true
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-silent:
			if first {
				return errLogSilent
			}
		case <-due:
			due = nil
			if err := delivery.shipRetrying(ctx); err != nil {
				return err
			}
		case line, open := <-lines:
			if !open {
				if err := delivery.shipRetrying(ctx); err != nil {
					return err
				}
				if streamErr == nil && first && known {
					return errLogSilent
				}
				return streamErr
			}
			if first && known && line.Time.After(delivery.start.At) {
				return errLogGap
			}
			first = false
			if err := delivery.add(line); err != nil {
				return errors.Join(err, delivery.shipRetrying(ctx))
			}
			if delivery.full() {
				due = nil
				if err := delivery.shipRetrying(ctx); err != nil {
					return err
				}
			} else if len(delivery.batch.Entries) > 0 && due == nil {
				due = time.After(logFlushDelay)
			}
		}
	}
}

// logDelivery sends the lines after a cursor to Web in batches and moves the cursor with each batch
// that arrived.
type logDelivery struct {
	a            *Agent
	target       discovery.Target
	advance      func(string, state.LogCursor) error
	start, next  state.LogCursor
	boundarySeen int
	batch        webclient.OTLPLogBatch
	size         int // about how many bytes the batch takes in a request
	positions    []state.LogCursor
	spans        []webclient.OTLPSpanEntry
}

func (a *Agent) newLogDelivery(target discovery.Target, advance func(string, state.LogCursor) error) *logDelivery {
	a.mu.RLock()
	start := a.logCursors[target.ID]
	a.mu.RUnlock()
	return &logDelivery{a: a, target: target, advance: advance, start: start, next: start,
		batch: webclient.OTLPLogBatch{ServiceName: target.ServiceName, ContainerID: target.ID, ContainerName: targetKey(target)}}
}

func (d *logDelivery) add(line discovery.DockerLogLine) error {
	stamp := line.Time
	if stamp.IsZero() {
		return fmt.Errorf("Docker log missing valid timestamp")
	}
	if stamp.Before(d.start.At) {
		return nil
	}
	if stamp.Equal(d.start.At) {
		d.boundarySeen++
		if d.boundarySeen <= d.start.Count {
			return nil
		}
	}
	if d.next.At.IsZero() {
		// Persist the initial tail boundary BEFORE attempting delivery, so
		// a failed first send also resumes with tail=all on the next run.
		d.next.At = stamp
		if err := d.advance(d.target.ID, d.next); err != nil {
			return err
		}
	}
	if stamp.After(d.next.At) {
		d.next = state.LogCursor{At: stamp}
	}
	if stamp.Equal(d.next.At) {
		d.next.Count++
	}
	body := trimText(line.Message, 8192)
	// Without a level: EveryUp reads it from the line, by the same rule as log files.
	d.batch.Entries = append(d.batch.Entries, webclient.OTLPLogEntry{Timestamp: stamp, Body: body, Attributes: map[string]string{"everyup.target.key": targetKey(d.target)}})
	d.positions = append(d.positions, d.next)
	d.size += len(body) + len(targetKey(d.target)) + 150
	if method, path, status, ok := parseAccessLog(body); ok && (d.a.traced == nil || !d.a.traced.isTraced(d.target.ServiceName)) {
		d.spans = append(d.spans, webclient.OTLPSpanEntry{Method: method, Path: path, StatusCode: status, Timestamp: stamp})
	}
	return nil
}

func (d *logDelivery) full() bool {
	return len(d.batch.Entries) >= logBatchLines || d.size >= logBatchBytes
}

func (d *logDelivery) clear() {
	d.batch.Entries, d.positions, d.spans, d.size = d.batch.Entries[:0], d.positions[:0], d.spans[:0], 0
}

// flush sends the batch in requests of its own.
func (d *logDelivery) flush(ctx context.Context) error {
	if len(d.batch.Entries) == 0 {
		return nil
	}
	d.a.paceLogRequest(ctx)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	// A request cut off by a shutdown may have arrived, and would be sent again after the start. The
	// client's own timeout still ends it.
	ctx = context.WithoutCancel(ctx)
	if err := d.a.web.SendOTLPLogBatch(ctx, d.batch, func(accepted int) error {
		return d.advance(d.target.ID, d.positions[accepted-1])
	}); err != nil {
		return err
	}
	d.a.sendLogSpans(ctx, []*logDelivery{d})
	d.clear()
	return nil
}

// paceLogRequest waits for the next turn to send a request to Web.
func (a *Agent) paceLogRequest(ctx context.Context) {
	a.paceMu.Lock()
	defer a.paceMu.Unlock()
	if wait := time.Until(a.lastLogSend.Add(logRequestInterval)); wait > 0 {
		pause(ctx, wait)
	}
	a.lastLogSend = time.Now()
}

// Synthetic API signals remain best-effort and cannot block log delivery.
func (a *Agent) sendLogSpans(ctx context.Context, deliveries []*logDelivery) {
	var batches []webclient.OTLPSpanBatch
	for _, d := range deliveries {
		if len(d.spans) > 0 {
			batches = append(batches, webclient.OTLPSpanBatch{ServiceName: d.target.ServiceName, ContainerID: d.target.ID, ContainerName: targetKey(d.target), Spans: d.spans})
		}
	}
	if len(batches) == 0 {
		return
	}
	a.paceLogRequest(ctx)
	if err := a.web.SendOTLPSpans(ctx, batches); err != nil {
		log.Printf("access-log span delivery failed: err=%v", err)
	}
}

type logShipment struct {
	delivery *logDelivery
	done     chan error
}

// sendFollowedLogs puts the lines of all followed containers into as few requests as possible.
func (a *Agent) sendFollowedLogs(ctx context.Context, stop <-chan struct{}) {
	var last time.Time
	for {
		var shipments []logShipment
		lines, size := 0, 0
		add := func(shipment logShipment) {
			shipments = append(shipments, shipment)
			lines += len(shipment.delivery.batch.Entries)
			size += shipment.delivery.size
		}
		select {
		case <-stop:
			return
		case shipment := <-a.logQueue:
			add(shipment)
		}
		send := time.After(time.Until(last.Add(logSendInterval)))
		for waiting := true; waiting && lines < logBatchLines && size < logBatchBytes; {
			select {
			case shipment := <-a.logQueue:
				add(shipment)
			case <-send:
				waiting = false
			case <-ctx.Done():
				waiting = false
			}
		}
		last = time.Now()
		a.shipLogs(context.WithoutCancel(ctx), shipments)
	}
}

func (a *Agent) shipLogs(ctx context.Context, shipments []logShipment) {
	batches := make([]webclient.OTLPLogBatch, len(shipments))
	deliveries := make([]*logDelivery, len(shipments))
	for i, shipment := range shipments {
		batches[i], deliveries[i] = shipment.delivery.batch, shipment.delivery
	}
	a.paceLogRequest(ctx)
	err := a.web.SendOTLPLogs(ctx, batches)
	if code, rejected := webclient.Rejected(err); rejected {
		if len(shipments) > 1 { // find the container whose lines Web refuses
			for _, shipment := range shipments {
				a.shipLogs(ctx, []logShipment{shipment})
			}
			return
		}
		// Kept, these lines would hold back every later line of the container.
		log.Printf("EveryUp Web refused %d log lines of %s with status %d; continuing with the next lines", len(batches[0].Entries), batches[0].ServiceName, code)
		err = nil
	}
	if err == nil {
		for _, d := range deliveries {
			_ = d.advance(d.target.ID, d.positions[len(d.positions)-1])
		}
		a.sendLogSpans(ctx, deliveries)
	}
	for _, shipment := range shipments {
		shipment.done <- err
	}
}

// ship sends the batch together with those of other followed containers.
func (d *logDelivery) ship(ctx context.Context) error {
	if len(d.batch.Entries) == 0 {
		return nil
	}
	shipment := logShipment{delivery: d, done: make(chan error, 1)}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case d.a.logQueue <- shipment:
	}
	if err := <-shipment.done; err != nil {
		return err
	}
	d.clear()
	return nil
}

// shipRetrying keeps the batch through a short outage of Web: the container may be gone afterwards.
func (d *logDelivery) shipRetrying(ctx context.Context) error {
	started, wait := time.Now(), time.Second
	for {
		err := d.ship(ctx)
		if err == nil || ctx.Err() != nil || time.Since(started) > logRetryWindow {
			return err
		}
		pause(ctx, wait)
		wait = min(wait*2, 10*time.Second)
	}
}

// forwardContainerLogs delivers the lines a container has written since the cursor.
func (a *Agent) forwardContainerLogs(ctx context.Context, target discovery.Target) error {
	a.mu.RLock()
	_, exists := a.logCursors[target.ID]
	a.mu.RUnlock()
	if !exists {
		// Old versions only saved a service timestamp. Replay its boundary
		// rather than assuming every replica had already been collected.
		if at := a.targetState(target).lastDockerLogAt; !at.IsZero() {
			if err := a.persistLogCursor(target.ID, state.LogCursor{At: at}); err != nil {
				return err
			}
		}
	}
	readStarted := time.Now()
	delivery := a.newLogDelivery(target, a.persistLogCursor)
	collected := 0
	err := a.docker.ReadLogsSince(ctx, target.ID, delivery.start.At, a.cfg.DockerLogTailLines, func(line discovery.DockerLogLine) error {
		pending := len(delivery.batch.Entries)
		if err := delivery.add(line); err != nil {
			return err
		}
		collected += len(delivery.batch.Entries) - pending
		// Bound collection memory as well as each outbound request. The client
		// additionally checks the actual encoded size before sending.
		if delivery.full() {
			if err := delivery.flush(ctx); err != nil {
				return err
			}
		}
		if collected >= logScanLines {
			return errLogScanLimit
		}
		return nil
	})
	if err != nil && !errors.Is(err, errLogScanLimit) {
		return err
	}
	if err := delivery.flush(ctx); err != nil {
		return err
	}
	if delivery.next.At.IsZero() {
		return a.persistLogCursor(target.ID, state.LogCursor{At: readStarted})
	}
	return err
}

// advanceLogCursor moves the cursor in memory; saveLogCursors writes it to disk. A save per batch would
// keep the disk busy with every container following its log.
func (a *Agent) advanceLogCursor(id string, cursor state.LogCursor) error {
	a.mu.Lock()
	a.logCursors[id] = cursor
	a.mu.Unlock()
	notify(a.cursorDirty)
	return nil
}

func (a *Agent) persistLogCursor(id string, cursor state.LogCursor) error {
	a.mu.Lock()
	if a.logCursors == nil {
		a.logCursors = make(map[string]state.LogCursor)
	}
	previous, existed := a.logCursors[id]
	a.logCursors[id] = cursor
	a.mu.Unlock()
	if err := a.saveState(); err != nil {
		a.mu.Lock()
		if existed {
			a.logCursors[id] = previous
		} else {
			delete(a.logCursors, id)
		}
		a.mu.Unlock()
		return err
	}
	return nil
}
