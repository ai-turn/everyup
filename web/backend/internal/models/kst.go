package models

import "time"

// KST is the zone of every time in an alert and of the days uptime is counted in. The container runs
// in UTC and EveryUp is Korean only: days cut in UTC would change at 09:00.
var KST = time.FixedZone("KST", 9*60*60)
