# Company LAN access

Current server: `DESKTOP-BJADPLU`, Wi-Fi address `192.168.68.106`.

Copy-view and copy-order actions use `AXEL_SHARE_ORIGIN` when the app is opened through localhost. This non-secret origin is configured in the ignored `.env` as `http://DESKTOP-BJADPLU:3000` and injected into the web build through a meta tag. Set it to the new server origin and rebuild/recreate `web` if the server name or port changes. Links copied while using a LAN or public URL keep that URL's origin. The setting does not grant account access or alter network/DNS configuration.

Share **http://DESKTOP-BJADPLU:3000** with colleagues on the same company LAN. The application and PostgreSQL still run entirely in Docker on this computer. The computer name remains unchanged across reboots; it is independent of the random Cloudflare tunnel URL. The server and Docker Desktop must be running.

Compose publishes only web on port 3000; PostgreSQL has no host port. This installation uses `BIND_ADDRESS=0.0.0.0`. New installations default to localhost via `.env.example`; choose LAN publishing deliberately.

## Windows firewall

Run the included script once from an Administrator PowerShell:

```powershell
& 'D:\Axel ERP\tools\network\Enable-Lan.ps1'
```

It adds only `AxelErp-Lan-Web`: inbound TCP 3000, Private/Domain profiles, `LocalSubnet` remote addresses. It does not disable the firewall or change other rules. A completion record is written to ignored `storage/network/lan-firewall.json`. Removing this named rule reverses the firewall change.

## Name resolution

On a colleague's computer, open the link in a browser. Local computer-name resolution depends on the company's network/client settings. If the name does not resolve, test http://192.168.68.106:3000 and contact the network administrator about local name resolution. The IP is the current DHCP address and can change. A guaranteed friendly name such as `axel.home.arpa` across all devices requires router/DNS configuration, which is not available in this session. Guest Wi-Fi/client isolation can also prevent peer access.

## Sessions and public access

`SECURE_COOKIES=auto` keeps `Secure` cookies on proxied HTTPS (Cloudflare) and permits cookies on internal HTTP, which is required for LAN login. Nginx forwards the client's protocol to the internal API. The internal HTTP link is not encrypted; use the existing HTTPS link for remote access. No database or Amazon credentials are sent to the browser.

Vercel can optionally act as an external reverse proxy in the future while everything remains hosted in Docker. It still needs a reachable, stable upstream tunnel; a `vercel.app` hostname does not make a random upstream hostname stable. No Vercel deployment has been created.
