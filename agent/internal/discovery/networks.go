package discovery

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
)

// Endpoint is a container's place in one Docker network.
type Endpoint struct {
	NetworkID, NetworkName string
	IP                     string
	Prefix                 netip.Prefix // of the network; only known of the Collector itself
	Joined                 bool         // the Collector entered it for a database, see JoinNetwork
}

// DatabaseContainer is a container with what it takes to reach it.
type DatabaseContainer struct {
	ID          string
	Name        string // as Docker shows it
	Running     bool
	HostNetwork bool
	Networks    []Endpoint
}

// SharesNetwork returns the address of the container in a network that both are in.
func (c DatabaseContainer) SharesNetwork(own []Endpoint) (Endpoint, bool) {
	for _, place := range c.Networks {
		if place.IP != "" && slices.ContainsFunc(own, func(e Endpoint) bool { return e.NetworkID == place.NetworkID }) {
			return place, true
		}
	}
	return Endpoint{}, false
}

// ContainersByKey returns the containers of the given keys (see stableServiceKey). Of several replicas it is the
// running one that was made last.
func (c *DockerClient) ContainersByKey(ctx context.Context, keys map[string]bool) (map[string]DatabaseContainer, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(containers, func(a, b dockerContainer) int { return int(a.Created - b.Created) })
	out := map[string]DatabaseContainer{}
	for _, container := range containers {
		key := stableServiceKey(container.ID, containerName(container), container.Labels)
		if !keys[key] || container.State != "running" && out[key].Running {
			continue
		}
		found := DatabaseContainer{ID: container.ID, Name: containerName(container), Running: container.State == "running", HostNetwork: container.HostConfig.NetworkMode == "host"}
		for name, network := range container.NetworkSettings.Networks {
			ip := network.IPAddress
			if ip == "" {
				ip = network.GlobalIPv6Address
			}
			found.Networks = append(found.Networks, Endpoint{NetworkID: network.NetworkID, NetworkName: name, IP: ip})
		}
		slices.SortFunc(found.Networks, func(a, b Endpoint) int { return strings.Compare(a.NetworkName, b.NetworkName) })
		out[key] = found
	}
	return out, nil
}

// joinedAlias marks the networks that the Collector entered by itself, so that it never leaves one that the
// user put it in. Docker keeps it with the connection, which lasts as long as the Collector's container.
const joinedAlias = "everyup-databases"

// Self is the Collector's own container. ID is "" when it does not run in one.
type Self struct {
	ID          string
	HostNetwork bool
	Networks    []Endpoint
}

var containerMount = regexp.MustCompile(`/containers/([0-9a-f]{64})/hostname`)

func (c *DockerClient) Self(ctx context.Context) (Self, error) {
	id, _ := os.Hostname()
	// A hostname of the user's own says nothing, but Docker mounts a file from the container's folder.
	if mounts, err := os.ReadFile("/proc/self/mountinfo"); err == nil {
		if match := containerMount.FindSubmatch(mounts); match != nil {
			id = string(match[1])
		}
	}
	var inspect struct {
		ID         string `json:"Id"`
		HostConfig struct {
			NetworkMode string `json:"NetworkMode"`
		} `json:"HostConfig"`
		NetworkSettings struct {
			Networks map[string]struct {
				NetworkID   string   `json:"NetworkID"`
				IPAddress   string   `json:"IPAddress"`
				IPPrefixLen int      `json:"IPPrefixLen"`
				Aliases     []string `json:"Aliases"`
			} `json:"Networks"`
		} `json:"NetworkSettings"`
	}
	status, err := c.request(ctx, http.MethodGet, "http://docker/containers/"+url.PathEscape(id)+"/json", nil, &inspect)
	if status == http.StatusNotFound {
		return Self{HostNetwork: true}, nil // it runs on the server itself
	}
	if err != nil {
		return Self{}, err
	}
	mode := inspect.HostConfig.NetworkMode
	self := Self{ID: inspect.ID, HostNetwork: mode == "host"}
	for name, network := range inspect.NetworkSettings.Networks {
		e := Endpoint{NetworkID: network.NetworkID, NetworkName: name, IP: network.IPAddress}
		if addr, err := netip.ParseAddr(network.IPAddress); err == nil {
			e.Prefix, _ = addr.Prefix(network.IPPrefixLen)
		}
		// Docker takes no alias in its default network.
		e.Joined = slices.Contains(network.Aliases, joinedAlias) || name == "bridge" && mode != "bridge" && mode != "default"
		self.Networks = append(self.Networks, e)
	}
	return self, nil
}

// DeniedError says that a Docker socket proxy refused a request, as opposed to Docker itself.
type DeniedError struct{ Status int }

func (e *DeniedError) Error() string {
	return fmt.Sprintf("the Docker socket proxy refused the request (%d)", e.Status)
}

// JoinNetwork puts the Collector into the network. The lowest priority keeps its default route where it was
// (Docker 28 and newer; older ones take the network whose name comes first).
func (c *DockerClient) JoinNetwork(ctx context.Context, selfID string, network Endpoint) error {
	config := map[string]any{"GwPriority": -1000}
	if network.NetworkName != "bridge" {
		config["Aliases"] = []string{joinedAlias}
	}
	_, err := c.request(ctx, http.MethodPost, "http://docker/networks/"+url.PathEscape(network.NetworkID)+"/connect",
		map[string]any{"Container": selfID, "EndpointConfig": config}, nil)
	return err
}

func (c *DockerClient) LeaveNetwork(ctx context.Context, selfID, networkID string) error {
	_, err := c.request(ctx, http.MethodPost, "http://docker/networks/"+url.PathEscape(networkID)+"/disconnect",
		map[string]any{"Container": selfID, "Force": true}, nil)
	return err
}

func (c *DockerClient) request(ctx context.Context, method, endpoint string, body, out any) (int, error) {
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, reader)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return resp.StatusCode, err
	}
	if resp.StatusCode >= 300 {
		var docker struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(data, &docker) != nil && (resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusMethodNotAllowed) {
			return resp.StatusCode, &DeniedError{resp.StatusCode}
		}
		return resp.StatusCode, fmt.Errorf("docker returned %d: %s", resp.StatusCode, docker.Message)
	}
	if out == nil {
		return resp.StatusCode, nil
	}
	return resp.StatusCode, json.Unmarshal(data, out)
}

// ContainerEvent is a container that started, got a signal, or ended.
type ContainerEvent struct {
	Action string `json:"Action"` // "start", "kill" or "die"
	Actor  struct {
		ID         string            `json:"ID"`
		Attributes map[string]string `json:"Attributes"`
	} `json:"Actor"`
}

// Stops reports whether the container ends or was told to. The signal comes seconds before the end.
func (e ContainerEvent) Stops() bool {
	// SIGINT, SIGQUIT, SIGKILL, SIGTERM and SIGRTMIN+3. Others, such as SIGHUP, let a database read its settings again.
	return e.Action == "die" || e.Action == "kill" && slices.Contains([]string{"2", "3", "9", "15", "37"}, e.Actor.Attributes["signal"])
}
