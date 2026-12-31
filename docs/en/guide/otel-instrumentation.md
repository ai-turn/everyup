# Header & body capture

Capture request and response **headers and bodies** with OpenTelemetry (OTel) to investigate failures.
If you only need response times and traces, start with the [automatic eBPF Observer](./ebpf-observer).
Header and body capture requires language-specific instrumentation settings.

## Bundled setup (Java, Node.js)

Docker Collector installation includes the `everyup-otel` helper and an OpenTelemetry bundle
(Java agent jar and Node.js bootstrap). Automatic setup targets Java and Node.js services running
under Compose.

| Language | Header capture | Body capture |
| --- | --- | --- |
| Java | Configured by the bundle | Requires application code |
| Node.js | Configured by the bundle | Off by default. Enable **요청·응답 바디도 수집** (also capture request/response bodies). |

Supported versions are JVM 8+, Node.js 18.19+ or 20.6+. Applying the settings restarts the selected
containers. See the header and body examples below for Java body capture and manual setup in other languages.

### Apply the settings

The Docker Collector receives app data only when the collection scope includes **API 요청** (API requests) or
**메트릭** (Metrics). If it includes neither (the **기본** (Basic) scope, for example), click **API 요청 연결**
(Connect API requests) in **상세 수집 설정** (detailed collection settings) and run the command it shows on the
server first.

1. In Web, open the server with the Docker Collector and choose **상세 수집 설정** (detailed collection
   settings) in the header's **Docker Collector 관리** (Manage Docker Collector, ⋮) menu.
2. Tick the Compose project and the Java or Node.js containers to change. Nothing is selected at first.
3. Enter the **앱의 Compose 파일 경로** (path to the app's Compose file) and whether to capture bodies, then click
   **변경 사항 확인** (Review changes).
4. Check which containers restart and which settings are added, then run the
   **변경 미리보기 명령** (change preview command).
5. When the real Compose validation passes, run the **적용 명령** (apply command) and
   check **상세 수집 적용 결과** (apply results) in Web.

The preview command validates Compose and the restart scope without changing the app. The apply
command writes a separate override beside the original Compose file and restarts only selected
services. A failed verification restores the previous configuration automatically.

### Confirm receipt and recover

Send requests to the app, then check **상세 수집 적용 결과** (apply results).
Web shows **설정 적용 검증 완료** (configuration verified) separately from **적용한 뒤 새 트레이스 수신**
(new traces since the change was applied). Traces may arrive through other paths such as eBPF, so receipt
alone does not prove header and body capture works. Inspect headers in the trace and, if you enabled
body capture, inspect the captured bodies too. A lack of traces due to no traffic does not trigger a rollback.

Run the following on the server with the application's Compose file to check status or undo changes.
`rollback` undoes only the last apply, and `remove` undoes everything applied to this Compose file.
`status` and `verify` check this server only and send nothing to Web.

```bash
sudo everyup-otel status ./docker-compose.yml
sudo everyup-otel verify ./docker-compose.yml
sudo everyup-otel rollback ./docker-compose.yml
sudo everyup-otel remove ./docker-compose.yml
```

::: details How `everyup-otel` works and what it records
The one-line Docker Collector installer also installs the `everyup-otel` helper at `/usr/local/bin/everyup-otel`.

The preview command (`everyup-otel plan ./docker-compose.yml --project=shop api=node`) validates running state, the
Compose project, and generated settings without changing app settings, containers, volumes, or networks. The apply
command works in the order below. A lock prevents concurrent CLI changes to the same Compose project.

- It validates Linux, Docker, the base Compose file, target runtimes, and the
  currently running containers before changing anything.
- It creates `everyup-app-<project>`, a network used only by this project, connects the Docker Collector to it, and
  populates the `everyup-instrumentation` volume from the Docker Collector image.
- It appends the EveryUp option once to existing `JAVA_TOOL_OPTIONS` or `NODE_OPTIONS` and writes a managed
  `docker-compose.everyup.yml` next to the original Compose file.
- It recreates only the selected services, then checks health, injection options,
  the read-only `/everyup` mount, and Collector network connectivity. Settings for unselected containers are preserved.
- If restart or verification fails, it restores and recreates the previous configuration.

The helper keeps rollback metadata in the app Compose directory's `.everyup`
folder. The app and the Docker Collector talk over the `everyup-app-<project>` network, so
`everyup-agent:4318` resolves without publishing an OTLP port. It is an internal network with no
route to the outside, and apps of other projects never join it. The app also keeps the networks it
already uses, so an address such as `http://api` still reaches the same container after applying.
Removing instrumentation deletes this network as well.

Recreating the `everyup-agent` container drops its connection to this network. The install command
from Web restores it. If you recreate the container another way, run `sudo everyup-otel reconnect`.

The apply command generated by Web includes `--report=<Docker Collector ID>/<run ID>`, so the
result is sent back to Web. A run plan must start within one hour of being issued, and a plan
that already completed cannot be applied again. Reporting uses the Web address and API key stored
in the server's `everyup-agent` container, so the key never appears in a command shown in the
browser or in the run result. If Web does not approve the run start, the app is not changed. If
reporting fails, check the CLI output.

Automatic and manual rollback results are recorded with the run. Recent runs remain visible when
you reopen the screen.
:::

Read on if you use another language, configure the SDK yourself, or want to know
the format of the spans the bundle produces.

## What EveryUp reads from a span

A span records one operation in a request's trace. Send spans over the OTLP protocol to the Docker
Collector's gateway at `http://everyup-agent:4318`, which attributes them to the matching service
and forwards them to Web, or directly to Web at `/api/v1/otlp/v1/traces`.
For direct connections, see [Monitoring setup](./monitoring-setup#direct-otel).
If the Docker Collector profile disables Docker discovery, each app must send its
service-scoped bearer token. To issue one, see [Networking](../reference/collector#networking).

To appear in a service's **API 요청** (API requests) tab, emit a **SERVER**-kind span per request with:

| Attribute | Type | Purpose |
| --- | --- | --- |
| `http.request.method` (or `http.method`) | string | Request method (required) |
| `http.response.status_code` (or `http.status_code`) | int | Status code (required) |
| `url.path` (or `http.target`) | string | Request path |
| `http.route` | string | Path template (optional, e.g. `/users/:id`) |
| `client.address` (or `net.peer.ip`) | string | Client IP (optional) |

A span without a method or status code is not counted as an API request.
Span duration becomes the request latency (sub-millisecond rounds up to 1ms).

## Headers

Headers are stored in the standard OTel span attributes
`http.request.header.<name>` and `http.response.header.<name>` and shown in the
trace panel's **헤더** (Headers) section. List the headers to capture for each language:

| Language | How |
| --- | --- |
| Java (agent jar) | `OTEL_INSTRUMENTATION_HTTP_SERVER_CAPTURE_REQUEST_HEADERS=content-type,user-agent` (and `..._CAPTURE_RESPONSE_HEADERS`) |
| Node (EveryUp bundle) | `OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST=content-type,user-agent` (and `..._SERVER_RESPONSE`) |
| Python (`opentelemetry-instrument`) | `OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST=content-type,user-agent` |
| Other or manual SDK | Set the attributes yourself on the SERVER span. |

Sensitive headers such as `authorization`, `cookie`, `set-cookie`, `x-api-key`, and
`x-custom-token` are masked at ingest **regardless of what you capture**. See
[Masking secrets](../reference/web#masking) for all the rules, including values outside headers.

## Request/response bodies (span events)

There is no standard span attribute for bodies, so send them as **events** on the
request span:

- The event names are `request_body_masked` and `response_body_masked`. You can send just one.
- Each event carries a `body` attribute holding the body text **you have already
  masked**. Strip secrets, tokens, and PII in your instrumentation before
  export. Mask first and truncate afterwards: a truncated body no longer
  parses as JSON, so the fields to mask cannot be found.
- For a body you could not mask, leave out `body` and send only the reason in `body_omitted`. The bundle and the
  examples below also send `body_size` (int), `body_truncated` (bool), and `mask_applied` (bool).
- Keep bodies small (the bundle default is 8KiB). Web stores up to 64KiB,
  cuts off the rest, and marks the body as truncated.

Any signed-in user can read captured bodies, whatever their role, and so can API tokens.
Every view is recorded in the [audit log](./audit-log) as a body view. Web strips the
bodies after `EVERYUP_RETENTION_BODYCAPTUREDAYS` days (default 7); the traces stay.

### Node.js

The EveryUp bundle handles this without code changes. Set `EVERYUP_CAPTURE_BODIES=true`, and use
`EVERYUP_BODY_MAX_BYTES` and `EVERYUP_MASKED_BODY_FIELDS` to adjust the size limit and the masked fields.

The bundle masks the configured fields in JSON objects and arrays. For JSON over the size limit, it masks and
sends only the beginning, without the last item that was cut off. It does not send the content of bodies it cannot
mask, such as form data, plain text, compressed responses, or broken JSON. For those, expand the span in the
trace panel: its event shows only the size and `body_omitted: not_json`.

Fields to mask are matched by their whole name.

- **Default list**: `password`, `token`, `secret`, `access_token`, `refresh_token`, and `api_key`. Case, hyphens (`-`), and
  underscores (`_`) are ignored, so `accessToken` and `api-key` are masked too. `tokenCount` and `passwordHint` are
  different names and are not masked.
- **A list set with `EVERYUP_MASKED_BODY_FIELDS`**: replaces the default list and ignores only case. With `card_no`,
  `CARD_NO` is masked but `cardNo` is not. To keep masking the default fields, include every spelling you need
  (for example, `password,token,secret,access_token,accessToken,refresh_token,refreshToken,api_key,apiKey,card_no,cardNo`).

::: warning JSON inside a string is not masked
When a JSON string value contains JSON again, as in `{"payload": "{\"password\": \"...\"}"}`, the fields inside it are
sent unmasked. If your app exchanges such bodies, add the outer field (`payload`) to the masked fields.
:::

### Java (Spring Boot example)

The OTel Java agent does not capture bodies, so add a class that puts them on the current span.
The class below reads a JSON body, masks its fields, and then truncates it to 8,192 characters. Bodies that
cannot be read as a JSON object or array, such as form data, plain text, or broken JSON, are recorded as
`body_omitted: not_json`, and bodies over 256 KiB as `body_omitted: too_large`, without their content.
The default list of masked fields and the matching rule are the same as in the Node.js bundle, and JSON inside a string is
not masked here either. The response the client receives is unchanged.

It needs the `io.opentelemetry:opentelemetry-api` dependency. On Spring Boot 4, change the three imports starting with
`com.fasterxml.jackson.databind` to `tools.jackson.databind`.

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
    private static final int MAX_READ = 256 * 1024; // the content of larger bodies is not sent
    private static final int MAX_SEND = 8192;       // truncate to this length after masking
    // Compared in lowercase without '_' and '-'. Add your own field names.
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
                : new byte[0]; // files and streams are not recorded
            record("response_body_masked", raw, raw.length);
        } catch (Exception e) {
            // a recording failure never affects the response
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
            return null; // not readable as JSON, so it cannot be masked: do not send the content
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

### Python (FastAPI/Starlette example)

This records request bodies with the same rules and event format as the Java example. `app` is your FastAPI or Starlette app.

```python
import json

from opentelemetry import trace

MAX_READ = 256 * 1024  # the content of larger bodies is not sent
MAX_SEND = 8192        # truncate to this length after masking
# Compared in lowercase without '_' and '-'. Add your own field names.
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
        return None  # not readable as JSON, so it cannot be masked: do not send the content


@app.middleware("http")
async def capture_request_body(request, call_next):
    size = int(request.headers.get("content-length") or 0)
    text, reason = None, "not_json"
    if "json" in request.headers.get("content-type", ""):
        raw = await request.body()  # Starlette caches it; handlers can still read it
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

Response-body capture with streaming responses is more involved in Starlette;
start with request bodies.

## Correlating logs with a request

The trace panel combines spans, API requests, and logs with the same **trace ID**.
To associate your application logs with a request:

- **Using OTLP logs**: configure the SDK log exporter and logging integration. Logs emitted inside
  a request appear in its trace panel when exported with the trace ID.
- **Using plain stdout logs**: print the trace ID or a `request_id` propagated through the
  `x-request-id` header in each line so you can search for it in Logs. Printing an ID in the message
  alone does not attach the log to the trace panel automatically.

If your service already logs request or response bodies, search those logs by the shared ID to
inspect the recorded content. Bodies that were never logged cannot be found this way.

## Double-counting

Handled automatically: while a service ships real spans through the Docker
Collector gateway, the Docker Collector pauses its access-log synthetic spans
for that service (it resumes ~10 minutes after real spans stop). If the same request arrives through two
paths, Web keeps only the more detailed record. Only apps that
send OTLP **directly to Web**, bypassing the gateway, can still double-count —
point them at the gateway instead.
