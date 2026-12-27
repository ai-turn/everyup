# Upgrade and uninstall

Web uses the `latest` image. `latest` is the newest stable release; to pin a
version, use its tag, such as `aiturn/everyup:1.2.0`. Upgrading means pulling the new images and
recreating the containers; collected data and settings are kept.

The monitoring bundle (Docker Collector and eBPF Observer) is pinned to the versions that match the Web that
made the install command. `docker compose pull` does not change them, so after upgrading Web,
[generate the install command again from that Web](#upgrade-bundle) and run it.

## Upgrade Web {#upgrade-web}

Data lives in the `everyup-data` volume, so it survives the container being recreated. For an
important production deployment, take a [backup](./backup-restore) first.

::: warning Versions you can upgrade from
You can upgrade directly from `v0.9.0-legacy-ui` or later. A database from an older build that used
groups must first be started once with `aiturn/everyup:1.0.0`, which converts the groups; then
upgrade to the latest version. If you skip that step, Web does not start and logs
`this database still has groups`.

Starting with v1.1.0, EveryUp removes the leftover group data from the database. After upgrading to v1.1.0 or later,
you cannot go back to v1.0.0 or earlier; to go back, restore a [backup](./backup-restore) taken
before the upgrade.
:::

::: warning Upgrading from v1.7.0 or earlier: write down your settings first {#keep-settings}
Up to v1.7.0, the retention periods, consecutive failure count, and collection interval changed on the **환경 설정**
(Settings) screen are stored only inside the container. Upgrading recreates the container, which resets them to the
defaults. Values set with environment variables are kept.

1. Before you upgrade, open **환경 설정** (Settings) and write the values down.
2. Right after the upgrade, select the same values again. If your retention periods were longer than the defaults, do this
   before the next midnight, when EveryUp deletes data past its retention period. Midnight is in
   UTC.
3. If you changed the collection interval, run `docker compose restart` to apply it.

From v1.7.1, these values are stored in the database, so later upgrades do not need this step.
:::

**On the dashboard server**, go to the `everyup` directory you created in the Quick Start. If you pinned the image, change
the version in `image` in `docker-compose.yml` first:

```bash
cd everyup
docker compose pull
docker compose up -d
```

Hosts connected as **Docker 환경** (Docker environments) in earlier versions become servers with the same
name, and their containers move to the server's **컨테이너** (Containers) tab. Old screen addresses redirect,
and the Docker Collector does not need a reinstall. If the same host was also registered as a separate server, see
[Merging servers on the same host](./monitoring-setup#same-host-merge).

## Upgrade the monitoring bundle {#upgrade-bundle}

[Upgrade Web](#upgrade-web) first, then do this for each server:

1. In Web, open the server and click **다시 설치** (Reinstall) in the header's **Docker Collector 관리** (Manage Docker Collector, ⋮) menu.
2. Run the install command it shows **on the monitored server**. The command works once, within 10 minutes.

The images change to the versions that match the new Web. The collection scope and the data already collected stay the
same. Apps with [header and body capture](./otel-instrumentation) use the
new capture code only after you apply it again, which restarts them; other apps need nothing. The installer backs up the existing `compose.yaml` as `compose.yaml.bak.<timestamp>`
before overwriting it, so copy over any edits you made to that file.

Check the new version with this command. The image tag must differ from the one before the reinstall.

```bash
sudo docker inspect -f '{{.Config.Image}}' everyup-agent
```

## Uninstall the monitoring bundle {#uninstall-bundle}

**On the monitored server**, in this order:

1. If any app uses [header and body capture](./otel-instrumentation), remove it
   first. Run this for each app Compose file.

   ```bash
   sudo everyup-otel remove ./docker-compose.yml
   ```

2. Remove the containers, the network, and the Collector's local state volume.

   ```bash
   sudo docker compose \
     --env-file /opt/everyup-agent/.env \
     -f /opt/everyup-agent/compose.yaml \
     down -v
   ```

3. Remove the configuration directory and the CLI.

   ```bash
   sudo rm -rf /opt/everyup-agent
   sudo rm -f /usr/bin/everyup-otel /usr/local/bin/everyup-otel
   ```

The installer never changed your app's Compose files, images, or containers, so there is nothing
else to revert.

To tidy up the dashboard too, open the server and click **Docker Collector 연결 해제** (Disconnect Docker
Collector) in the header's **Docker Collector 관리** (Manage Docker Collector, ⋮) menu. The Collector connection is blocked and already collected data is kept.

## Uninstall Web {#uninstall-web}

**On the dashboard server**, in the `everyup` directory:

```bash
cd everyup
docker compose down
```

`docker compose down` removes the container only and keeps the data volume. Running
`docker compose up -d` again in the same directory starts with the previous data.

::: danger To delete the data as well
`docker compose down -v` also deletes the `everyup-data` volume. All collected data, accounts,
notification channels, and the encryption key are removed and cannot be recovered. Take a
[backup](./backup-restore) first if you need one.
:::

## Start over from scratch {#reinstall}

If an installation went wrong and you want a clean start, finish
[Uninstall the monitoring bundle](#uninstall-bundle), then generate a new install command in Web
and run it. Connection codes work only once, so re-running the old command fails.
