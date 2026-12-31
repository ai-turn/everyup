package hostmetrics

import (
	"errors"
	"testing"
	"time"
)

const testFilesystems = `nodev	sysfs
nodev	tmpfs
nodev	overlay
nodev	nfs4
nodev	cifs
nodev	zfs
	ext4
	xfs
	vfat
	squashfs
	fuseblk
`

func TestDiskMountsListsTheHostsDisksOnce(t *testing.T) {
	const mounts = `overlay / overlay rw 0 0
/dev/sda2 /etc/hosts ext4 rw 0 0
/dev/sda2 /data ext4 rw 0 0
/dev/sda2 /hostfs ext4 ro 0 0
tmpfs /hostfs/run tmpfs rw 0 0
/dev/sda1 /hostfs/boot/efi vfat rw 0 0
/dev/loop3 /hostfs/snap/core/1 squashfs ro 0 0
/dev/sdb1 /hostfs/data xfs rw 0 0
/dev/sdb1 /hostfs/srv/bound xfs rw 0 0
/dev/sdc1 /hostfs/mnt/my\040disk ext4 rw 0 0
nas:/share /hostfs/mnt/nas nfs4 rw 0 0
//nas/share /hostfs/mnt/win cifs rw 0 0
overlay /hostfs/var/lib/docker/overlay2/ab/merged overlay rw 0 0
tank/docker/ab /hostfs/var/lib/docker/zfs/graph/ab zfs rw 0 0
tank/files /hostfs/tank zfs rw 0 0
/dev/sdd1 /hostfs2 ext4 rw 0 0
`
	want := []diskMount{
		{"/dev/sda2", "/hostfs", "/"},
		{"/dev/sdb1", "/hostfs/data", "/data"},
		{"tank/files", "/hostfs/tank", "/tank"},
		{"/dev/sda1", "/hostfs/boot/efi", "/boot/efi"},
		{"/dev/sdb1", "/hostfs/srv/bound", "/srv/bound"},
		{"/dev/sdc1", "/hostfs/mnt/my disk", "/mnt/my disk"},
	}
	got := diskMounts(mounts, testFilesystems, "/hostfs")
	if len(got) != len(want) {
		t.Fatalf("got %+v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("%d: got %+v, want %+v", i, got[i], want[i])
		}
	}
	// Run on the server itself, root is /.
	if got := diskMounts("/dev/sda2 / ext4 rw 0 0\n/dev/sdb1 /data xfs rw 0 0\n", testFilesystems, ""); len(got) != 2 || got[0].name != "/" || got[1].name != "/data" {
		t.Fatalf("root /: %+v", got)
	}
}

func TestADiskThatDoesNotAnswerIsAskedOnce(t *testing.T) {
	reader := New(t.TempDir(), "")
	release, asked := make(chan struct{}), make(chan struct{}, 2)
	reader.stat = func(path string) (Disk, error) {
		if path == "/stuck" {
			asked <- struct{}{}
			<-release
		}
		return Disk{Size: 1}, nil
	}
	if _, err := reader.measure("/stuck"); err == nil {
		t.Fatal("a disk that does not answer was measured")
	}
	start := time.Now()
	if _, err := reader.measure("/stuck"); err == nil || time.Since(start) > diskWait/2 {
		t.Fatalf("asked again: %v after %v", err, time.Since(start))
	}
	if disk, err := reader.measure("/data"); err != nil || disk.Size != 1 {
		t.Fatalf("another disk: %+v %v", disk, err)
	}
	if len(asked) != 1 {
		t.Fatalf("asked %d times", len(asked))
	}
	close(release)
	for i := 0; ; i++ {
		if _, err := reader.measure("/stuck"); err == nil {
			return
		} else if i > 100 {
			t.Fatal("not measured after it answered again")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestSetDiskPathMeasuresOnlyThatPath(t *testing.T) {
	reader := New(t.TempDir(), "/hostfs/data")
	reader.stat = func(path string) (Disk, error) {
		if path != "/hostfs/data" {
			return Disk{}, errors.New(path)
		}
		return Disk{Total: 100, Used: 40, Size: 80}, nil
	}
	disk, all, err := reader.disks()
	if err != nil || all != nil || disk.Mount != "" || disk.Percent() != 50 {
		t.Fatalf("%+v %+v %v", disk, all, err)
	}
}
