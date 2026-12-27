# Versions

One list of the programs your servers, containers and apps use, with their versions. When a vulnerability is announced, search for the
program to find which servers and containers need an update. Open it from **버전** (Versions) in the sidebar, at `/versions`.

EveryUp does not decide whether a version is vulnerable. Compare the version in the announcement with the one in the list.

![The version list. Each name and version has one line, with links to the servers, containers and apps that use it.](/images/guide/versions-light.webp){.only-light width=713 height=620}
![The version list. Each name and version has one line, with links to the servers, containers and apps that use it.](/images/guide/versions-dark.webp){.only-dark width=713 height=620}

## Find a program

The list opens with the main programs only: operating systems and kernels, web servers, application servers, databases, language
runtimes, the main program of each container image, and entries made by hand. **A search covers every installed package as well.**

- Searching for `openssl` also finds the packages built from it, such as `libssl3`. Security announcements usually name the source package.
- Distribution packages show the full version, such as `3.0.13-0ubuntu3.6`. Distributions often fix a vulnerability by raising only the last
  part, so compare with the version in the distribution's own security notice.
- To see one server, pick it under **전체 서버** (All servers), or select **버전 보기** (View versions) at the top of that server's page. The
  search and the server stay in the address, so you can share the link.

Below the results, EveryUp names the servers that send no versions, and the servers and containers whose packages it could not read. Check those yourself.

## What is collected {#collected}

| Where | Versions | Needs |
| --- | --- | --- |
| Docker server | Operating system, kernel, every installed package (dpkg, rpm, apk) | Infrastructure or API requests in the Docker Collector's collection scope |
| Container | The image's name and tag, its main program (image settings such as `NGINX_VERSION`), every package installed in the image (dpkg, rpm, apk) | Container state in the Docker Collector's collection scope |
| Linux server without Docker | Operating system, kernel, every installed package (dpkg, rpm), and Java, Tomcat, Node.js, nginx and Apache that run without being a package | [An infrastructure connection](./monitoring-setup#linux-server) |
| Windows server | Operating system with its update number, the list of installed programs, IIS, .NET, SQL Server, and Java, Tomcat, Node.js, nginx and Apache that run from an unpacked folder | [An infrastructure connection](./monitoring-setup#windows-server) |
| App | The language runtime, such as Java, Node.js, Python or .NET | An [OpenTelemetry connection](./monitoring-setup#direct-otel) |

The Docker Collector sends the whole list every 20 minutes, and a server with an infrastructure connection every 50 minutes, so an update shows
within the hour. When a server has sent nothing for over a day, its entries carry the time of the last list.

A program that is found is never run; only its files are read. Names and versions are sent, never environment variables or command lines. The files
of each image are read once. When the files of a running program do not say its version, the list shows `알 수 없음` (Unknown).

If you use a [Docker socket proxy](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md), also allow `IMAGES` so that
the main program of each image is collected.

## What is not collected {#not-collected}

The following is not in the list. **No search result does not mean that a program is not installed.** Add the important ones
[by hand](#manual).

- **Libraries inside an app**: Spring, Next.js, Log4j and anything else deployed with the app.
- **Programs not installed as a package**: on a server without Docker only Java, Tomcat, Node.js, nginx and Apache are found, while they run.
  Programs unpacked or built by hand on a Docker server, or copied into an image, are not listed unless the image's settings name the version.
- **Programs installed for a single Windows user**: only those installed for the whole server are read.
- **Images without a package list**, made of a single executable. Their name and tag are listed.
- **Packages changed inside a running container**: the same image is not read again. Build and deploy a new image to see the change.
- **Stopped containers**, and the Docker Collector and eBPF Observer themselves.
- The **language runtime of an app** connected with [**자동 수집**](./monitoring-setup#auto-collect) (Automatic collection).
- The operating system and packages of a **server without a Docker Collector or an infrastructure connection**, or with only an OpenTelemetry
  Collector that runs in Docker.

## Entries by hand {#manual}

Add versions that cannot be collected, such as an external service or a network device, with **직접 입력** (Enter by hand). Admins only.

Enter the name and version, then pick a server under **쓰는 곳** (Used by). For anything that is not one of your servers, pick **등록하지 않은 곳**
(Not registered) and name it, for example `external cache`. Edit or delete an entry from the menu on its row. These entries never change on their
own, so correct the version after an update. Adding, editing and deleting is recorded in the [audit log](./audit-log), and deleting a
server also deletes the entries made for it.
