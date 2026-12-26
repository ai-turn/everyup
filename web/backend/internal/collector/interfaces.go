package collector

import (
	"path/filepath"
	"strings"
)

// InterfaceLinks is what /sys/class/net says about each network interface: which of device, master,
// master/device, bridge, tun_flags and lower_* exist there.
type InterfaceLinks map[string]map[string]bool

const sysClassNet = "/sys/class/net/"

// Add records one existing path below /sys/class/net. Under Docker the host's files are below /hostfs.
func (links InterfaceLinks) Add(path string) {
	_, path, found := strings.Cut(path, sysClassNet)
	name, link, ok := strings.Cut(path, "/")
	if !found || !ok {
		return
	}
	if links[name] == nil {
		links[name] = map[string]bool{}
	}
	links[name][link] = true
}

// Counts reports whether an interface's traffic is added to the server's. A bond, bridge, VLAN or
// tunnel shows the traffic of the hardware below it a second time, so where the server has hardware
// interfaces only those count. Without any (a container), those that stand on nothing count. Where
// nothing is known, every interface but loopback does.
func (links InterfaceLinks) Counts(name string) bool {
	if name == "lo" {
		return false
	}
	for _, link := range links {
		if link["device"] {
			// Azure's accelerated networking: the second adapter's traffic is already in its master's.
			return links[name]["device"] && !links[name]["master/device"]
		}
	}
	return len(links[name]) == 0
}

// localInterfaceLinks reads this host's interfaces. It is empty outside Linux.
func localInterfaceLinks() InterfaceLinks {
	links := InterfaceLinks{}
	for _, link := range []string{"device", "master", "master/device", "bridge", "tun_flags", "lower_*"} {
		paths, _ := filepath.Glob(sysClassNet + "*/" + link)
		for _, path := range paths {
			links.Add(filepath.ToSlash(path))
		}
	}
	return links
}
