---
layout: home

hero:
  name: EveryUp · Self-hosted monitoring for teams
  text: Catch outages first, and see why in one place
  tagline: One container to install. No inbound ports on monitored servers.
  actions:
    - theme: brand
      text: Get started
      link: /en/guide/quickstart
    - theme: alt
      text: Demo (Korean UI)
      link: https://ai-turn.github.io/everyup/demo/

# 히어로 제목 위의 릴리스 소식 한 줄 (HomeNews.vue). 릴리스할 때 고친다.
news:
  label: New version
  text: v1.14.2 · Metric charts now expand in place
  link: https://github.com/ai-turn/everyup/releases/tag/v1.14.2

carousel:
  - title: Overview
    image: overview
    alt: EveryUp overview. Tiles at the top show ongoing outages, the lowest 90-day uptime, and error logs in 24 hours. The chart below draws response times for Checkout API, which is not responding, alongside other monitors and shades the outage in red.
  - title: Uptime
    image: uptime
    alt: Storefront uptime monitor showing 90-day uptime with 30-day and 24-hour figures below it, beside the 90-day check history and the days left on its certificate, followed by the check response time chart and the outage history table.
  - title: Logs
    image: logs
    alt: Logs from every app and container ordered by errors, with each one’s 24-hour error and warning counts and trend and its latest error message.
  - title: Infrastructure
    image: infra
    alt: The infrastructure tab of the edge-host-01 server. Usage charts for the last 6 hours show CPU at 67.4% and memory at 72.8% (needs a check, threshold 70%), followed by disk usage at 41.2% and network received and sent rates. Both charts mark the 70% check threshold, and the CPU chart also shows the 80% alert rule line.
  - title: API requests
    image: api
    alt: The API requests tab of the shop/api container on the prod-server server. Tiles compare requests, errors, and p95 response time in the last 10 minutes with last week. The trend below draws requests by status code, error rate, and response time on one time axis and marks a deploy.
  - title: Traces
    image: trace
    alt: The trace panel for a payment request that failed with 503. The place that failed (POST payments.partner.io/charge) and the cause (payment gateway timeout) come first, followed by each step as a bar on a time axis, the related log, and the masked request and response bodies.
  - title: Alerts
    image: alerts
    alt: The alert rules tab of the alerts screen. Rules can be filtered by severity, type, and firing state. Six firing rules are at the top with how long they have been firing, and each rule shows its severity, target, and condition.

cards:
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>'
    title: Sites that stop responding
    details: Check web addresses, ports, and hosts (by ping), and scheduled jobs with heartbeats.
    link: /en/guide/uptime-monitors
    linkText: Add an uptime monitor
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M22 8c0-2.3-.8-4.3-2-6"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/></svg>'
    title: Missed outages
    details: Alerts go to Slack, Telegram, email, and more. Acknowledging an outage stops repeat alerts.
    link: /en/guide/notifications
    linkText: Set up notifications
  - icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>'
    title: Changes no one can trace
    details: There are two roles, admin and read-only, and the audit log records who changed what.
    link: /en/guide/users-roles
    linkText: See users and roles
---
