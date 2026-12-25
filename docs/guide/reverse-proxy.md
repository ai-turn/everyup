# 리버스 프록시

EveryUp 앞에 nginx, Caddy, Traefik 같은 리버스 프록시를 두고 HTTPS로 서비스할 때의 설정입니다.

## 실제 접속자 IP 받기

프록시 뒤에서는 EveryUp에 직접 연결하는 쪽이 프록시입니다. 아무것도 설정하지 않으면 감사 로그의 출처 IP,
로그인 시도 제한, API 토큰의 마지막 사용 IP가 모두 **프록시 주소 하나**가 됩니다. 그러면 한 사람이 로그인을
여러 번 틀려도 모든 사용자가 함께 막힙니다.

프록시가 넘겨주는 헤더에서 접속자 IP를 읽게 하려면 `docker-compose.yml`과 같은 디렉터리의 `.env`에 프록시의
주소를 적고 `docker compose up -d`를 실행합니다.

```bash
# .env
EVERYUP_TRUSTED_PROXIES=172.18.0.0/16
# EVERYUP_PROXY_HEADER=X-Real-IP
```

- **`EVERYUP_TRUSTED_PROXIES`** · 기본값 비어 있음\
  헤더를 믿을 프록시의 IP나 CIDR(`10.0.0.0/8, 172.18.0.2`). 비어 있으면 어떤 헤더도 믿지 않습니다.
- **`EVERYUP_PROXY_HEADER`** · 기본값 `X-Forwarded-For`\
  프록시가 접속자 IP를 넣는 헤더. `X-Forwarded-For` 또는 `X-Real-IP`.

같은 Docker 네트워크의 프록시 컨테이너라면 그 네트워크의 대역(`docker network inspect`의 `Subnet`)을,
호스트에서 도는 프록시라면 Docker 브리지의 게이트웨이 주소를 적습니다. 값이 잘못되면 EveryUp이 시작하지
않고 로그에 까닭을 남깁니다.

### 동작 방식

- 요청이 **목록에 있는 프록시에서 왔을 때만** 헤더를 읽습니다. 그 밖의 연결이 보낸 `X-Forwarded-For`나
  `X-Real-IP`는 무시하므로 헤더로 IP를 속일 수 없습니다.
- `X-Forwarded-For`는 **오른쪽부터** 읽고, 목록에 있는 프록시 주소는 건너뜁니다. 맨 왼쪽 값은 접속자가
  직접 써 넣을 수 있기 때문입니다. 프록시를 두 겹(CDN → nginx)으로 두었다면 둘 다 목록에 넣습니다.
- 읽을 수 없는 값이 나오면 거기서 멈추고, 마지막으로 믿을 수 있었던 주소를 씁니다.

프록시는 고른 헤더를 **반드시 직접 써야** 합니다. 그렇지 않으면 접속자가 보낸 헤더가 그대로 전달됩니다.

### nginx

```nginx
# 앱과 Collector가 보내는 데이터. 기본값 1MB로는 큰 요청이 413으로 거절됩니다.
client_max_body_size 4m;

location / {
    proxy_pass http://everyup:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    # 실시간 화면(WebSocket)
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

EveryUp이 받는 요청 하나의 크기는 4MiB까지입니다(압축해서 보내면 압축한 크기). `client_max_body_size`를 더 크게 정해도 이 한도는 늘지 않습니다.

`X-Real-IP`를 쓰려면 `proxy_set_header X-Real-IP $remote_addr;`를 넣고 `EVERYUP_PROXY_HEADER=X-Real-IP`로
정합니다.

### Caddy

```caddyfile
everyup.example.com {
    reverse_proxy everyup:3001
}
```

Caddy는 `X-Forwarded-For`를 스스로 채웁니다.

## 사설 인증서로 HTTPS 쓰기 {#private-ca}

모든 서버가 이미 믿는 인증 기관(예: Let's Encrypt)의 인증서를 쓰면 따로 할 일이 없습니다. 회사 안에서만 쓰는 인증 기관의
인증서라면, 모니터링할 서버와 Docker Collector 컨테이너가 모두 그 인증 기관을 믿어야 합니다. 둘은 신뢰 목록이 따로 있습니다.

| 믿지 않는 곳 | 나타나는 증상 |
| --- | --- |
| 모니터링할 서버 | 설치 명령이 `curl: (60) SSL certificate …`로 끝나고 아무것도 설치되지 않습니다. |
| Collector 컨테이너 | 설치는 끝나지만 데이터가 오지 않습니다. `sudo docker logs everyup-agent`에 `x509: certificate signed by unknown authority`가 나옵니다. |

**모니터링할 서버에서** 다음 순서로 합니다. 인증 기관의 인증서 파일이 `company-ca.crt`일 때의 예입니다.

1. 서버의 신뢰 목록에 추가합니다. Ubuntu와 Debian의 명령입니다.

   ```bash
   sudo cp company-ca.crt /usr/local/share/ca-certificates/
   sudo update-ca-certificates
   ```

2. Web에서 만든 설치 명령을 실행합니다.
3. Collector 컨테이너에 인증서를 넣는 파일을 만들고 다시 시작합니다.

   ```bash
   sudo cp company-ca.crt /opt/everyup-agent/ca.crt
   sudo chmod 644 /opt/everyup-agent/ca.crt
   sudo tee /opt/everyup-agent/ca.yaml > /dev/null <<'EOF'
   services:
     everyup-agent:
       environment:
         SSL_CERT_FILE: /ca.crt
       volumes:
         - /opt/everyup-agent/ca.crt:/ca.crt:ro
   EOF
   sudo docker compose \
     --env-file /opt/everyup-agent/.env \
     -f /opt/everyup-agent/compose.yaml \
     -f /opt/everyup-agent/ca.yaml \
     up -d
   ```

설치 명령을 다시 실행하면 3번의 설정이 빠지므로, 다시 설치하거나 업그레이드한 뒤에는 3번의 마지막 명령을 한 번 더 실행하세요.

## 공개 주소

사용자가 접속하는 외부 주소(`https://everyup.example.com`)를 `EVERYUP_PUBLIC_URL`에 적습니다. 초대 링크, 알림의 장애 확인
링크, Docker 설치 명령, OTLP 연결 안내가 이 주소를 씁니다. 자세한 내용은 [Web 환경 변수](../reference/web.md)에 있습니다.
