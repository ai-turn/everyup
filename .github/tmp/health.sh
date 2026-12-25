set -u
docker tag aiturn/everyup:latest everyup:new
docker pull -q aiturn/everyup:1.7.5
docker run -d --name new everyup:new; docker run -d --name old aiturn/everyup:1.7.5
mkdir -p ~/h/everyup && cp web/docker-compose.yml ~/h/everyup/ && (cd ~/h/everyup && docker compose up -d)
sleep 38
for c in new old everyup; do
  echo "===== $c"; docker inspect -f '{{.State.Health.Status}} {{json .State.Health.Log}} {{json .Config.Healthcheck}}' $c
  docker exec $c sh -c 'cat /etc/alpine-release; cat /etc/hosts; time wget --no-verbose --tries=1 --spider http://localhost:3001/api/v1/health; echo "exit $?"; wget --no-verbose --tries=1 --spider http://127.0.0.1:3001/api/v1/health; echo "exit $?"'
done
