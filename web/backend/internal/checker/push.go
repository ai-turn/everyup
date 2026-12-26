package checker

import (
	"log"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// pushTick is how often push monitors look for a missed signal, so a miss is recorded at most this late.
const pushTick = 10 * time.Second

// MissedPushMessage is the failure recorded when no signal arrived in time.
const MissedPushMessage = "예정된 시각까지 신호가 오지 않았습니다"

// pushDue is when a silent push monitor records its next failure: interval + grace after its last
// signal, then once more every interval while it stays silent. The wait also restarts when the monitor
// is saved or resumed (updatedAt) and when EveryUp starts (started): a signal sent while EveryUp was
// down never arrived, and that is not the job's fault.
func pushDue(svc *models.Service, lastResult *time.Time, started time.Time) time.Time {
	since := started
	if svc.UpdatedAt.After(since) {
		since = svc.UpdatedAt
	}
	if svc.LastPushAt != nil && svc.LastPushAt.After(since) {
		since = *svc.LastPushAt
	}
	interval := time.Duration(svc.Interval) * time.Second
	due := since.Add(interval + time.Duration(svc.GracePeriod)*time.Second)
	if lastResult != nil && lastResult.Add(interval).After(due) {
		due = lastResult.Add(interval)
	}
	return due
}

// PushDueAt is when the monitor's next failure is recorded if no signal arrives, for the screens. nil
// when nothing is due: another type, paused, or no signal yet.
func (s *Scheduler) PushDueAt(svc *models.Service, lastResult *time.Time) *time.Time {
	if svc.Type != models.ServiceTypePush || !svc.IsActive || svc.LastPushAt == nil {
		return nil
	}
	due := pushDue(svc, lastResult, s.startedAt)
	return &due
}

// missedPush returns the failure to record when a push monitor's signal is overdue, else nil.
// A monitor that has never received a signal stays pending: the job may not be wired up yet,
// so misses only count after the first signal.
func (s *Scheduler) missedPush(svc *models.Service, now time.Time) *CheckResult {
	if svc.LastPushAt == nil {
		return nil
	}
	var lastResult *time.Time
	if latest, err := s.metricRepo.GetByServiceID(svc.ID, 1); err != nil {
		log.Printf("Failed to read last result for %s: %v", svc.ID, err)
		return nil
	} else if len(latest) > 0 {
		lastResult = &latest[0].CheckedAt
	}
	if now.Before(pushDue(svc, lastResult, s.startedAt)) {
		return nil
	}
	return &CheckResult{Status: models.CheckStatusFailure, ErrorMessage: MissedPushMessage, CheckedAt: now}
}

// RecordPush stores a signal a job sent to its push monitor's URL. ok=false is the job reporting its
// own failure; message is the job's optional note. Paused monitors ignore signals.
func (s *Scheduler) RecordPush(svc *models.Service, ok bool, message string) error {
	if !svc.IsActive {
		return nil
	}
	now := time.Now()
	if err := s.serviceRepo.SetLastPush(svc.ID, now); err != nil {
		return err
	}
	result := &CheckResult{Status: models.CheckStatusSuccess, ErrorMessage: message, CheckedAt: now}
	if !ok {
		result.Status = models.CheckStatusFailure
		if message == "" {
			result.ErrorMessage = "작업이 실패 신호를 보냈습니다"
		}
	}
	s.record(svc, result)
	return nil
}
