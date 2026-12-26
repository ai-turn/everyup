import com.sun.net.httpserver.*; import java.net.*;
class Main { public static void main(String[] a) throws Exception {
  HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);
  s.createContext("/", x -> { String p = x.getRequestURI().getPath(); int c = p.startsWith("/missing") ? 404 : p.startsWith("/boom") ? 500 : 200;
    byte[] b = System.getenv("WHO").getBytes(); x.sendResponseHeaders(c, b.length); x.getResponseBody().write(b); x.close(); });
  s.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(4)); s.start(); } }
