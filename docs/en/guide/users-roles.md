# Users and roles

Give each person who shares an EveryUp instance an account. There are two roles, **관리자** (Admin) and
**읽기 전용** (Read-only). EveryUp sends no email: the admin copies an invite link or a temporary password
and hands it over.

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| **관리자** (Admin) | Every screen and setting, user management | - |
| **읽기 전용** (Read-only) | View every other screen, [acknowledge incidents](./notifications#acknowledge), read captured request/response bodies (each view is recorded), change their own password | Add, edit or delete anything, change settings, open the users, API tokens or audit log pages, reveal Docker Collector API keys |

The server enforces roles, not the UI. If a read-only account calls the API directly, every changing
request is refused with `403 READ_ONLY`. Changing a role or disabling an account applies **from that
user's next request** (no new login needed).

A read-only account does not see add buttons or row **More** menus, and the sidebar hides
**사용자** (Users), **API 토큰** (API tokens) and **감사 로그** (Audit log). Primary actions in detail headers (for example
**일시정지** (Pause) on a monitor, **서버 설정** (Server settings)) stay in place but are disabled, with the
reason on hover. The account line at the bottom of the sidebar shows the current role.

## Inviting a user

In **환경 설정** (Settings), open **사용자** (Users). **사용자 초대** (Invite user) opens the
invite window.

| Field | Description |
| --- | --- |
| **이름** (Name) | Shown to other users. The invitee can change it when accepting. Required with a **임시 비밀번호** (Temporary password). |
| **이메일** (Email) | Used as the login ID. No email is sent. |
| **역할** (Role) | Defaults to **읽기 전용** (Read-only) |
| **초대 방식** (Invite method) | **초대 링크** (Invite link, recommended) or **임시 비밀번호** (Temporary password) |

- **Invite link**: the invitee opens the link, sets a name and password, and is signed in. The link works
  **once, within 72 hours**. The list shows `초대됨` (Invited) and the time left; **초대 링크 다시 만들기**
  (Recreate invite link) in the row menu issues a new link and voids the old one. If the old link is still
  valid, it asks first.
- **Temporary password**: the window shows the sign-in address, email and temporary password once.
  **로그인 정보 복사** (Copy login details) copies all three lines to hand over. The user must choose a new password at the first
  login and cannot use any other screen until then.

::: tip The address in the link
The start of invite and password reset links (`https://…`), and the sign-in address handed over with a temporary
password, come from `EVERYUP_PUBLIC_URL` (the same setting
alert messages use for links). Without it, EveryUp uses the address the admin has open in the browser. Before
copying, check that the recipient can reach that address too. If it only opens on that computer, such as
`localhost`, the window says so.
:::

## Managing users

![The user list. 데모 관리자 (you) and 이서연 are admins, 박지호 and 한예린 are read-only, and 한예린 is inactive. The 사용자 초대 (Invite user) button is at the top right.](/images/guide/users-roles-light.webp){.only-light width=713 height=385}
![The user list. 데모 관리자 (you) and 이서연 are admins, 박지호 and 한예린 are read-only, and 한예린 is inactive. The 사용자 초대 (Invite user) button is at the top right.](/images/guide/users-roles-dark.webp){.only-dark width=713 height=385}

From a row's **More** menu:

- **역할 바꾸기** (Change role): also works for someone who has not accepted yet; the invite link already sent keeps
  working. When a user becomes read-only, the read-and-write tokens they created only read.
- **비밀번호 재설정 링크 만들기** (Create password reset link): the link works **once, within 24 hours**. When the user
  resets their password with it, all of their existing sessions end. If an earlier link is still valid, it asks before
  creating a new one, because the new link voids the old one. An unused link also stops working when the user changes
  their own password.
- **비활성화** (Disable) / **다시 활성화** (Enable again): disabling blocks login at once, ends open
  sessions, voids unused reset links and revokes every API token the user created. Enabling the account again does not
  bring them back; the user signs in again and creates new tokens.
- **삭제** (Delete): the user leaves the list and cannot log in. The account row is kept so names in records
  stay readable, and the same email can be invited again. A pending invite shows **초대 취소** (Cancel invite) instead.

Even an admin cannot do these:

- Demote, disable or delete the last active admin. At least one must remain.
- Change their own role, or disable or delete their own account. Another admin has to.

## Changing your password

In **환경 설정** (Settings) › **내 계정** (My account), click **변경** (Change) next to **비밀번호** (Password). Enter the
current password and a new one (at least 8 characters, at most 72 bytes). **다른 모든 기기에서 로그아웃** (Sign out of all other devices) ends every
session except this browser. Read-only accounts can change their own password.

To sign out of this browser, click **로그아웃** (Sign out) next to your name in **내 계정** (My account).

## Failed login lockout

**Ten wrong passwords in a row** lock that account for **15 minutes**; even the right password is refused
meanwhile. Separately, login attempts from one IP are limited to 5 per 15 minutes. If an admin account is
locked or the password is lost, restart Web with `EVERYUP_ADMIN_USERNAME` and `EVERYUP_ADMIN_PASSWORD` (see
[Web configuration](../reference/web.md)): that account gets the new password and comes back as an active,
unlocked admin. If the password changed or the account was disabled, its earlier sessions and unused invite and reset
links also end. API tokens it created are not affected.

## Upgrading

The existing admin and signed-in sessions keep working after an upgrade.

## Security notes

- Invite and reset links are 32 random bytes; the server stores only their SHA-256 hash. The raw link is
  shown once, to the admin who created it.
- Sign-ins and failed sign-ins, lockouts, password changes, link use, invites, role changes, disabling
  and deleting are written to the [audit log](./audit-log.md).
