# 헤더·바디 상세 수집

요청·응답 **헤더·바디**를 OpenTelemetry(OTel)로 수집해 실패 원인을 조사할 수 있습니다.
응답 시간과 트레이스만 필요하다면 먼저 [API 요청 자동 수집](./ebpf-observer)을 확인하세요.
헤더·바디를 수집하려면 앱의 언어에 맞게 OpenTelemetry를 설정해야 합니다.

## 자동 설정 (Java, Node.js)

Docker Collector를 설치할 때 `everyup-otel` CLI와 OpenTelemetry 번들(Java agent jar,
Node.js 부트스트랩)이 함께 준비됩니다. 자동 적용 대상은 Compose로 실행 중인 Java·Node.js 컨테이너입니다.

| 언어 | 헤더 수집 | 바디 수집 |
| --- | --- | --- |
| Java | 자동 설정 | 코드 추가 필요 |
| Node.js | 자동 설정 | 기본은 꺼져 있고, **요청·응답 바디도 수집**을 선택하면 켜집니다. |

지원 버전은 JVM 8+, Node.js 18.19+ 또는 20.6+입니다. 설정을 적용하면 선택한 컨테이너를 재시작합니다.
Java 바디 수집이나 다른 언어의 수동 설정은 아래의 헤더·바디 예시를 참고하세요.

### 적용하기

수집 범위에 **API 요청**이나 **메트릭**이 있어야 Docker Collector가 앱의 데이터를 받습니다. 둘 다 없으면
(예: **기본** 범위) **상세 수집 설정**에서 **API 요청 연결**을 눌러 범위를 넓히고, 표시된 적용 명령을 서버에서 먼저 실행하세요.

1. Web에서 Docker Collector가 있는 서버를 열고, 서버 페이지 상단의 **Docker Collector 관리**(⋮) 메뉴에서 **상세 수집 설정**을 선택합니다.
2. Compose 프로젝트와 적용할 Java·Node.js 컨테이너를 체크박스로 선택합니다. 처음에는 아무것도 선택되어 있지 않습니다.
3. **앱의 Compose 파일 경로**와 바디 수집 여부를 입력하고 **변경 사항 확인**을 누릅니다.
4. 재시작 대상과 추가되는 설정을 확인하고 **변경 미리보기 명령**을 실행합니다.
5. Compose 검증을 통과하면 **적용 명령**을 실행하고 Web의 **상세 수집 적용 결과**를 확인합니다.

미리보기 명령은 앱을 변경하지 않고 Compose와 재시작 범위를 검증합니다. 적용 명령은 원본 Compose 파일이
있는 디렉터리에 override 파일을 따로 만들고 선택한 컨테이너만 재시작합니다. 검증에 실패하면 직전 설정으로 자동 복구합니다.

### 수신 확인과 복구

앱에 요청을 보낸 뒤 **상세 수집 적용 결과**를 확인하세요.
Web은 **설정 적용 검증 완료**와 **적용한 뒤 새 트레이스 수신**을 따로 표시합니다.
새 트레이스에는 eBPF 같은 다른 경로로 들어온 것도 섞여 있으므로, 트레이스가 들어왔다고 해서
헤더·바디 수집까지 성공한 것은 아닙니다. 트레이스에서 헤더를 확인하고, 바디 수집을 켰다면 요청·응답 바디도
확인하세요. 트래픽이 없어 트레이스가 들어오지 않더라도 자동 복구는 하지 않습니다.

애플리케이션 Compose가 있는 서버에서 아래 명령으로 상태를 확인하거나 설정을 되돌립니다.
`rollback`은 마지막 적용만 되돌리고, `remove`는 이 Compose 파일에 적용한 상세 수집을 모두 해제합니다.
`status`와 `verify`는 이 서버의 상태만 확인하고 결과를 Web으로 보내지 않습니다.

```bash
sudo everyup-otel status ./docker-compose.yml
sudo everyup-otel verify ./docker-compose.yml
sudo everyup-otel rollback ./docker-compose.yml
sudo everyup-otel remove ./docker-compose.yml
```

::: details `everyup-otel`의 동작과 실행 기록
`everyup-otel` CLI는 설치 명령으로 Docker Collector를 설치할 때 `/usr/local/bin/everyup-otel`에 함께 설치됩니다.

미리보기 명령(`everyup-otel plan ./docker-compose.yml --project=shop api=node`)은 실행 상태, Compose 프로젝트와
생성할 설정을 검증하고, 앱 설정·컨테이너·볼륨·네트워크는 바꾸지 않습니다. 적용 명령은 다음 순서로 동작합니다.
여러 CLI가 같은 Compose를 동시에 변경하지 못하도록 잠금을 겁니다.

- 바꾸기 전에 Linux, Docker, 기본 Compose 파일, 대상 런타임, 실행 중인 컨테이너를 검증합니다.
- 이 프로젝트 전용 네트워크 `everyup-app-<프로젝트>`를 만들어 Docker Collector를 연결하고, Docker Collector 이미지에 들어 있는
  Java·Node.js용 파일을 `everyup-instrumentation` 볼륨에 복사합니다.
- 기존 `JAVA_TOOL_OPTIONS`·`NODE_OPTIONS` 값 뒤에 EveryUp 옵션을 한 번만 덧붙이고, 같은 디렉터리에 관리용
  `docker-compose.everyup.yml`을 만듭니다.
- 선택한 컨테이너만 다시 만들고 healthcheck 결과, 추가한 옵션, 읽기 전용 `/everyup` 마운트, Docker
  Collector와의 네트워크 연결을 확인합니다. 선택하지 않은 컨테이너의 기존 설정은 유지됩니다.
- 재시작이나 검증에 실패하면 이전 설정으로 자동 복구하고 컨테이너를 다시 만듭니다.

롤백 정보는 앱 Compose 디렉터리의 `.everyup` 폴더에 보관합니다. 앱과 Docker Collector는
`everyup-app-<프로젝트>` 네트워크에서 통신하므로 OTLP 포트를 외부에 열지 않아도 `everyup-agent:4318`로 접근할 수 있습니다.
이 네트워크는 외부로 나가는 경로가 없는 내부 네트워크이고, 다른 프로젝트의 앱은 연결하지 않습니다. 앱이 사용하던 네트워크도
그대로 유지되므로 `http://api`처럼 서비스 이름으로 호출하는 주소는 적용한 뒤에도 같은 컨테이너로 연결됩니다.
상세 수집을 해제하면 이 네트워크도 삭제합니다.

`everyup-agent` 컨테이너를 다시 만들면 이 네트워크와의 연결이 끊깁니다. Web에서 만든 설치 명령은 자동으로 다시
연결합니다. 다른 방법으로 컨테이너를 다시 만들었다면 `sudo everyup-otel reconnect`를 실행하세요.

Web에서 만든 적용 명령에는 `--report=<Docker Collector ID>/<실행 ID>`가 들어 있어 실행 결과가
Web으로 전송됩니다. 적용 명령은 만든 지 1시간 안에 실행해야 하며, 이미 끝난 명령은
다시 쓸 수 없습니다. 결과를 보낼 때는 해당 서버의 `everyup-agent` 컨테이너에 저장된
Web 주소와 API Key를 사용하므로, 키가 브라우저에 표시되는 명령이나 실행 결과에 포함되지
않습니다. Web이 실행 시작을 승인하지 않으면 앱을 변경하지 않습니다. 결과 전송에 실패하면
CLI 출력을 확인하세요.

자동·수동 롤백의 성공 여부도 실행 기록에 남으며, 최근 실행 기록은 화면을 다시 열어도 볼 수 있습니다.
:::

아래 내용은 다른 언어를 쓰거나, SDK를 직접 설정하거나, 번들이 만드는 span의 형식을
알고 싶을 때 참고하세요.

## API 요청에 필요한 span attribute

span은 요청 처리 과정의 한 작업을 기록한 데이터입니다. 앱의 span은 OTLP 프로토콜로
Docker Collector의 게이트웨이(`http://everyup-agent:4318`)에 보내거나 Web의
`/api/v1/otlp/v1/traces`로 직접 보냅니다. 게이트웨이로 보내면 Docker Collector가
span을 알맞은 컨테이너에 연결해 Web으로 전달합니다. 직접 연결은 [모니터링 설정](./monitoring-setup#direct-otel)을 참고하세요.
수집 범위에서 컨테이너 상태를 선택하지 않았다면 앱마다 발급한 bearer 토큰을 함께
보내야 합니다. 발급 방법은 [네트워킹](../reference/collector#networking)을 참고하세요.

앱의 **API 요청** 탭에 요청이 표시되려면, 요청마다 **SERVER** 종류의 span에 아래 attribute를
담아 보내야 합니다.

| Attribute | 타입 | 용도 |
| --- | --- | --- |
| `http.request.method` (또는 `http.method`) | string | 요청 메서드(필수) |
| `http.response.status_code` (또는 `http.status_code`) | int | 상태 코드(필수) |
| `url.path` (또는 `http.target`) | string | 요청 경로 |
| `http.route` | string | 경로 템플릿(선택, 예: `/users/:id`) |
| `client.address` (또는 `net.peer.ip`) | string | 클라이언트 IP(선택) |

메서드나 상태 코드가 없는 span은 API 요청으로 집계하지 않습니다. 요청의 응답 시간은 span
duration을 그대로 쓰며, 1ms 미만은 1ms로 올립니다.

## 헤더

헤더는 표준 OTel span attribute인 `http.request.header.<이름>`과
`http.response.header.<이름>`에 담겨 트레이스 패널의 **헤더** 섹션에 표시됩니다. 캡처할
헤더는 언어마다 다음과 같이 allowlist로 지정합니다.

| 언어 | 방법 |
| --- | --- |
| Java (agent jar) | `OTEL_INSTRUMENTATION_HTTP_SERVER_CAPTURE_REQUEST_HEADERS=content-type,user-agent` (응답 헤더는 `..._CAPTURE_RESPONSE_HEADERS`) |
| Node (EveryUp 번들) | `OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST=content-type,user-agent` (응답 헤더는 `..._SERVER_RESPONSE`) |
| Python (`opentelemetry-instrument`) | `OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST=content-type,user-agent` |
| 기타, 수동 SDK | SERVER span에 attribute를 직접 설정 |

민감한 헤더(`authorization`, `cookie`, `set-cookie`, `x-api-key`, `x-custom-token` 등)는 **어떤 설정으로
캡처하든** 수집 단계에서 마스킹합니다. 헤더 밖의 값까지 포함한 전체 규칙은 [민감 정보 마스킹](../reference/web#masking)에
있습니다.

## 요청/응답 바디 (span 이벤트)

바디에 해당하는 표준 span attribute가 없으므로, 요청 span에 **이벤트**로 담습니다.

- 이벤트 이름은 `request_body_masked`와 `response_body_masked`입니다. 둘 중 하나만 보내도 됩니다.
- 각 이벤트의 `body` attribute에는 **이미 마스킹한** 바디를 담습니다. 비밀번호, 토큰, 개인정보는
  보내기 전에 앱에서 제거하세요. 바디가 길어 잘라야 한다면 마스킹을 먼저 하세요. 자른 바디는 JSON으로 읽을 수 없어 마스킹할 필드를 찾지 못합니다.
- 마스킹하지 못한 바디는 `body` 없이 `body_omitted`에 이유만 담아 보냅니다. 번들과 아래 예시는
  `body_size`(int), `body_truncated`(bool), `mask_applied`(bool)도 함께 보냅니다.
- 바디는 되도록 작게 보내세요(번들 기본값 8KiB). Web은 64KiB까지만 저장하고, 넘는 부분은 잘라서
  truncated로 표시합니다.

수집된 바디는 로그인한 사용자라면 역할과 관계없이 볼 수 있고, API 토큰으로도 읽을 수 있습니다.
바디를 열 때마다 [감사 로그](./audit-log)에 **바디 열람**으로 남습니다. 바디는
`EVERYUP_RETENTION_BODYCAPTUREDAYS`일(기본 7일)이 지나면 지우고, 트레이스는 남깁니다.

### Node.js

EveryUp 번들이 처리하므로 코드를 고칠 필요가 없습니다. `EVERYUP_CAPTURE_BODIES=true`만
설정하면 되고, `EVERYUP_BODY_MAX_BYTES`와 `EVERYUP_MASKED_BODY_FIELDS`로 최대 크기와
마스킹할 필드를 조정할 수 있습니다.

번들은 JSON 객체와 배열에서 지정한 필드를 마스킹해 보냅니다. 최대 크기를 넘는 JSON은 앞부분만 마스킹해
보내고, 잘린 마지막 항목은 보내지 않습니다. 폼 데이터, 일반 텍스트, 압축된 응답, 깨진 JSON처럼 마스킹할 수 없는
바디는 내용을 보내지 않습니다. 이때 트레이스 패널에서 span을 펼치면 이벤트에 크기와 `body_omitted: not_json`만 표시됩니다.

마스킹할 필드는 이름 전체를 비교해 찾습니다.

- **기본 목록**: `password`, `token`, `secret`, `access_token`, `refresh_token`, `api_key`입니다. 대소문자, 하이픈(`-`),
  언더스코어(`_`)는 무시하므로 `accessToken`과 `api-key`도 마스킹합니다. `tokenCount`와 `passwordHint`는 다른
  이름이므로 마스킹하지 않습니다.
- **`EVERYUP_MASKED_BODY_FIELDS`로 지정한 목록**: 기본 목록을 대체하며 대소문자만 무시합니다. `card_no`를 지정하면
  `CARD_NO`는 마스킹하지만 `cardNo`는 마스킹하지 않습니다. 기본 필드도 계속 마스킹하려면 필요한 표기를 모두 함께
  적으세요(예: `password,token,secret,access_token,accessToken,refresh_token,refreshToken,api_key,apiKey,card_no,cardNo`).

::: warning 문자열 안의 JSON은 마스킹하지 않습니다
`{"payload": "{\"password\": \"...\"}"}`처럼 JSON 문자열 값 안에 다시 JSON이 들어 있으면 그 안의 필드는 마스킹하지
않고 그대로 보냅니다. 이런 바디를 주고받는다면 바깥 필드(`payload`)를 마스킹할 필드로 지정하세요.
:::

### Java (Spring Boot 예시)

OTel Java agent는 바디를 캡처하지 않으므로, 바디를 현재 span에 넣는 클래스를 추가합니다.
아래 클래스는 JSON 바디를 읽어 필드를 마스킹한 다음 8,192자로 자릅니다. 폼, 일반 텍스트, 깨진 JSON처럼
JSON 객체나 배열로 읽지 못한 바디는 `body_omitted: not_json`으로, 256KiB를 넘는 바디는
`body_omitted: too_large`로 기록하고 내용은 보내지 않습니다. 마스킹할 필드의 기본 목록과 비교 규칙은 Node.js 번들과 같고, 문자열 안의 JSON도
마찬가지로 마스킹하지 않습니다. 클라이언트가 받는 응답은 바뀌지 않습니다.

`io.opentelemetry:opentelemetry-api` 의존성이 필요합니다. Spring Boot 4에서는 `com.fasterxml.jackson.databind`로
시작하는 import 세 줄을 `tools.jackson.databind`로 바꾸세요.

```java
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.trace.Span;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import org.springframework.web.util.ContentCachingRequestWrapper;

@ControllerAdvice
public class BodyCapture extends OncePerRequestFilter implements ResponseBodyAdvice<Object> {
    private static final int MAX_READ = 256 * 1024; // 이보다 큰 바디는 내용을 보내지 않음
    private static final int MAX_SEND = 8192;       // 마스킹한 뒤 이 길이로 자름
    // 소문자로, '_'와 '-'를 빼고 비교합니다. 앱에서 쓰는 필드 이름을 추가하세요.
    private static final Set<String> MASKED = Set.of(
        "password", "token", "secret", "accesstoken", "refreshtoken", "apikey");

    private final ObjectMapper mapper;

    public BodyCapture(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        var cached = new ContentCachingRequestWrapper(req, MAX_READ + 1);
        try {
            chain.doFilter(cached, res);
        } finally {
            byte[] raw = cached.getContentAsByteArray();
            record("request_body_masked", raw, Math.max(raw.length, req.getContentLengthLong()));
        }
    }

    @Override
    public boolean supports(MethodParameter type, Class<? extends HttpMessageConverter<?>> converter) {
        return true;
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter type, MediaType contentType,
            Class<? extends HttpMessageConverter<?>> converter, ServerHttpRequest req, ServerHttpResponse res) {
        try {
            byte[] raw = body instanceof byte[] bytes ? bytes
                : body instanceof String text ? text.getBytes(StandardCharsets.UTF_8)
                : body != null && contentType.getSubtype().endsWith("json") ? mapper.writeValueAsBytes(body)
                : new byte[0]; // 파일과 스트림은 기록하지 않음
            record("response_body_masked", raw, raw.length);
        } catch (Exception e) {
            // 기록에 실패해도 응답은 그대로 보냄
        }
        return body;
    }

    private void record(String event, byte[] raw, long size) {
        Span span = Span.current();
        if (raw.length == 0 || !span.isRecording()) return;
        boolean tooLarge = raw.length > MAX_READ;
        String text = tooLarge ? null : maskJson(raw);
        boolean truncated = text != null && text.length() > MAX_SEND;
        var attributes = Attributes.builder()
            .put("body_size", size)
            .put("body_truncated", truncated)
            .put("mask_applied", text != null);
        if (text == null) attributes.put("body_omitted", tooLarge ? "too_large" : "not_json");
        else attributes.put("body", truncated ? text.substring(0, MAX_SEND) : text);
        span.addEvent(event, attributes.build());
    }

    private String maskJson(byte[] raw) {
        try {
            JsonNode json = mapper.readTree(raw);
            if (json == null || !(json.isObject() || json.isArray())) return null;
            mask(json);
            return json.toString();
        } catch (Exception e) {
            return null; // JSON으로 읽지 못하면 마스킹할 수 없으므로 내용을 보내지 않음
        }
    }

    private static void mask(JsonNode node) {
        if (node instanceof ObjectNode object) {
            for (var field : new ArrayList<>(object.properties())) {
                String name = field.getKey().replaceAll("[_-]", "").toLowerCase(Locale.ROOT);
                if (MASKED.contains(name)) object.put(field.getKey(), "***");
                else mask(field.getValue());
            }
        } else {
            node.forEach(BodyCapture::mask);
        }
    }
}
```

### Python (FastAPI/Starlette 예시)

Java 예시와 같은 규칙과 이벤트 형식으로 요청 바디를 기록합니다. `app`은 FastAPI나 Starlette 앱입니다.

```python
import json

from opentelemetry import trace

MAX_READ = 256 * 1024  # 이보다 큰 바디는 내용을 보내지 않음
MAX_SEND = 8192        # 마스킹한 뒤 이 길이로 자름
# 소문자로, '_'와 '-'를 빼고 비교합니다. 앱에서 쓰는 필드 이름을 추가하세요.
MASKED = {"password", "token", "secret", "accesstoken", "refreshtoken", "apikey"}


def mask(value):
    if isinstance(value, dict):
        return {
            k: "***" if k.replace("_", "").replace("-", "").lower() in MASKED else mask(v)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [mask(v) for v in value]
    return value


def mask_json(raw):
    try:
        doc = json.loads(raw)
        if not isinstance(doc, (dict, list)):
            return None
        return json.dumps(mask(doc), ensure_ascii=False).encode("utf-8", "replace").decode()
    except (ValueError, RecursionError):
        return None  # JSON으로 읽지 못하면 마스킹할 수 없으므로 내용을 보내지 않음


@app.middleware("http")
async def capture_request_body(request, call_next):
    size = int(request.headers.get("content-length") or 0)
    text, reason = None, "not_json"
    if "json" in request.headers.get("content-type", ""):
        raw = await request.body()  # Starlette이 캐시하므로 핸들러도 계속 읽을 수 있음
        size = len(raw)
        if size > MAX_READ:
            reason = "too_large"
        else:
            text = mask_json(raw)
    if size:
        content = {"body_omitted": reason} if text is None else {"body": text[:MAX_SEND]}
        trace.get_current_span().add_event("request_body_masked", {
            **content,
            "body_size": size,
            "body_truncated": text is not None and len(text) > MAX_SEND,
            "mask_applied": text is not None,
        })
    return await call_next(request)
```

Starlette에서 스트리밍 응답의 바디를 캡처하는 것은 더 복잡하므로, 요청 바디부터 수집하세요.

## 로그를 요청에 연결하기

트레이스 패널은 같은 **트레이스 ID**를 가진 로그·span·API 요청을 한 요청으로 묶어 보여줍니다.
애플리케이션 로그를 이 패널에 표시하려면 다음과 같이 합니다.

- **OTLP 로그를 쓰는 경우**: SDK의 로그 exporter를 설정하고 앱에서 쓰는 로깅 라이브러리와 연동하세요. 요청을 처리하는 동안 남긴
  로그에 트레이스 ID가 포함되면 해당 트레이스 패널에 표시됩니다.
- **일반 stdout 로그를 쓰는 경우**: 각 로그 줄에 트레이스 ID나 `x-request-id` 헤더로 전파하는
  `request_id`를 출력하면 로그 화면에서 같은 ID로 검색할 수 있습니다. 메시지에 ID를 출력하는 것만으로
  트레이스 패널에 자동 연결되지는 않습니다.

앱 로그에 요청·응답 바디가 이미 기록되어 있다면 같은 ID로 검색해 기록된 내용을 확인할 수 있습니다.
로그에 남기지 않은 바디는 ID로 검색해도 나오지 않습니다.

## 중복 집계

중복 집계는 자동으로 막습니다. 앱이 Docker Collector 게이트웨이로 실제 span을 보내는 동안에는, Docker
Collector가 그 앱의 access log에서 추출한 요청을 보내지 않습니다. 마지막 span을 받은 지 약 10분이 지나면 access log에서 추출한 요청을 다시 보냅니다. 같은 요청이 두 경로로 들어오면 Web이 더 자세한 기록 하나만 남깁니다.

다만 게이트웨이를 거치지 않고 **Web으로 직접** OTLP를 보내는 앱은 중복으로 집계될 수 있으므로,
게이트웨이로 보내도록 설정하세요.
