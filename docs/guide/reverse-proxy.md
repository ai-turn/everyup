# 리버스 프록시

EveryUp 앞에 nginx, Caddy, Traefik 같은 리버스 프록시를 두고 HTTPS로 서비스할 때의 설정입니다.

## 실제 접속자 IP 받기

프록시 뒤에서는 EveryUp에 직접 연결하는 쪽이 프록시입니다. 아무것도 설정하지 않으면 감사 로그의 출처 IP,
로그인 시도 제한, API 토큰의 마지막 사용 IP가 모두 **프록시 주소 하나**가 됩니다. 그러면 한 사람이 로그인을
여러 번 틀려도 모든 사용자가 함께 막힙니다.

프록시가 넘겨주는 헤더에서 접속자 IP를 읽게 하려면 프록시의 주소를 알려 줍니다.

```yaml
services:
  everyup:
    environment:
      EVERYUP_TRUSTED_PROXIES: 172.18.0.0/16   # 프록시의 IP 또는 CIDR, 쉼표로 여러 개
      # EVERYUP_PROXY_HEADER: X-Real-IP       # 기본값은 X-Forwarded-For
```

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `EVERYUP_TRUSTED_PROXIES` | 비어 있음 | 헤더를 믿을 프록시의 IP나 CIDR(`10.0.0.0/8, 172.18.0.2`). 비어 있으면 어떤 헤더도 믿지 않습니다 |
| `EVERYUP_PROXY_HEADER` | `X-Forwarded-For` | 프록시가 접속자 IP를 넣는 헤더. `X-Forwarded-For` 또는 `X-Real-IP` |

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

`X-Real-IP`를 쓰려면 `proxy_set_header X-Real-IP $remote_addr;`를 넣고 `EVERYUP_PROXY_HEADER=X-Real-IP`로
정합니다.

### Caddy

```caddyfile
everyup.example.com {
    reverse_proxy everyup:3001
}
```

Caddy는 `X-Forwarded-For`를 스스로 채웁니다.

## 공개 주소

프록시 뒤의 주소(`https://everyup.example.com`)를 `EVERYUP_PUBLIC_URL`에 적습니다. 초대 링크, 알림의 장애 확인
링크, Docker 설치 명령, OTLP 연결 안내가 이 주소를 씁니다. 자세한 내용은 [Web 환경 변수](../reference/web.md)에 있습니다.
