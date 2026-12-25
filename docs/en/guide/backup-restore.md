# Backup and restore

Run these commands **on the dashboard server**, in the `everyup` directory from the [Quick Start](./quickstart) (where
`docker-compose.yml` is).

A backup file holds the accounts, servers, alert rules and channels, and all collected records. **It does not include the
encryption key.** Without the key, Web cannot read the Bot Tokens, Webhook URLs, and API keys after a restore, so
[store the key separately](#encryption-key).

## Keep the encryption key {#encryption-key}

- If you set `EVERYUP_ENCRYPTION_KEY` in `.env`, also store that value outside the dashboard server, such as in a password
  manager.
- If you did not, a generated key is in the data volume. Store the value this command prints:

```bash
docker compose exec everyup cat /app/data/.encryption_key
```

## Backup {#backup}

Web keeps running. These commands create the backup file, copy it to the dashboard server, and remove it from the container.

```bash
docker compose exec everyup ./server backup /tmp/everyup.db
docker compose cp everyup:/tmp/everyup.db ./everyup-backup.db
docker compose exec everyup rm /tmp/everyup.db
```

When the first command succeeds, it prints the file path, the size, and the integrity check result:

```text
Backup created: /tmp/everyup.db
Size: 73728000 bytes
Integrity check: ok
```

On failure it prints an error starting with `Backup failed:`, exits with a non-zero code, and removes the unfinished file. It
never overwrites: if the file already exists, it fails. A backup needs about as much free space as the database.

::: warning On v1.7.5 or earlier, stop the container to back up {#backup-before-1-8}
v1.7.5 and earlier have no `backup` command. Running the commands above makes no backup and tries to start a second Web on the
same database. Before upgrading to v1.8.0, back up like this instead. It also copies the automatically generated encryption key.

```bash
docker stop everyup
docker cp everyup:/app/data/. ./everyup-data-backup
docker start everyup
```
:::

::: warning Do not copy the database file directly
Copying `monitoring.db` with `cp` or `docker cp` while Web is running can produce a corrupt backup.
:::

The backup file contains account data and logs. Keep it where others cannot read it.

### Back up every day {#schedule}

Use cron on the host. This example saves a dated file to `/var/backups/everyup` at 3 a.m. every day. Create the directory first,
then add the line with `sudo crontab -e`.

```txt
0 3 * * * f=everyup-$(date +\%F).db; docker exec everyup ./server backup /tmp/$f && docker cp everyup:/tmp/$f /var/backups/everyup/$f; docker exec everyup rm -f /tmp/$f
```

Move the files to another server or storage, and delete old ones yourself.

## Restore {#restore}

On a new server, first prepare the Compose file and `.env` as in step 1 of the [Quick Start](./quickstart), but do not start Web
yet.

1. In `.env`, set `EVERYUP_ENCRYPTION_KEY` to the key of the installation you backed up. If it used a generated key, use the
   [value you stored](#encryption-key).
2. Stop Web, put the backup file into the data volume, and start again. This **replaces the current data and cannot be undone**;
   back it up first if you need it.

```bash
docker compose down
docker compose run --rm -T everyup sh -c \
  'rm -f data/monitoring.db* && cat > data/monitoring.db' < everyup-backup.db
docker compose up -d
```

A file put in place with `docker cp` belongs to a different user than the one Web runs as, so Web cannot open it and keeps
restarting. The command above creates the file as the right user.

Then sign in with an account from the backed-up installation and use **테스트** (Test) in the notification channel list to confirm
delivery. If the key does not match, Web cannot read the channel secrets and the test fails.
