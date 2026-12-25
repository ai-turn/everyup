set -u
docker tag aiturn/everyup:latest everyup:new
docker run -d --name new everyup:new; docker run -d --name old -e EVERYUP_SERVER_PORT=8088 everyup:new
mkdir -p ~/h/everyup && cp web/docker-compose.yml ~/h/everyup/ && (cd ~/h/everyup && docker compose up -d)
sleep 18
for c in new old everyup; do
  echo "===== $c"; docker inspect -f '{{.State.Health.Status}} {{json .State.Health.Log}} {{json .Config.Healthcheck}}' $c
  [ "$(docker inspect -f '{{.State.Health.Status}}' $c)" = healthy ] || exit 1
done
