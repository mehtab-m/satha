# Satha · سطحة

Request a flatbed tow truck the way you request a ride. A citizen shares their location and names a fare; nearby truck drivers answer with their own price; the citizen picks one and follows the truck on the map until the vehicle is delivered.

Built for Dubai (AED, English with Arabic as the second language), but it works wherever the phone's GPS is.

```
Satha/
├─ backend/   Node + Express + Socket.IO API, data in one JSON file
└─ mobile/    Expo (React Native) app: citizen and driver interfaces
```

## Run it

You need Node 20 or newer, and the **Expo Go** app on each phone.

**1. Start the backend**

```powershell
cd backend
npm install
npm start
```

It listens on port 4000. The first time, Windows asks whether Node may accept connections: allow it on private networks, or phones cannot reach it.

**2. Start the app** (second terminal)

```powershell
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go (Android) or the Camera app (iPhone). The phone and the computer must be on the same Wi-Fi.

The app finds the backend by itself: it uses the same computer the Expo server runs on, port 4000. If it cannot connect, open **Server** on the welcome screen (or in the account screen) and type the address, for example `http://192.168.1.20:4000`.

## Test with two devices

1. **Phone A**: register as **Citizen**. Allow location. You see your position and the trucks around you.
2. **Phone B**: register as **Truck driver** (plate number and truck type), then switch **On duty**.
3. **Phone A**: choose a drop-off, adjust the fare if you like, press **Request satha**.
4. **Phone B**: the request appears at once and the phone vibrates. Press **Make an offer** and send the citizen's fare, the fare the app recommends, or your own.
5. **Phone A**: the driver's offer arrives with a green **REAL DRIVER** badge. Press **Accept**.
6. **Phone A** now shows the truck moving along the road path, the minutes and the kilometres left. **Phone B** shows the route to the pickup, with **Navigate**, **Call**, then **I have arrived → Vehicle loaded · start trip → Complete delivery**.

A request reaches every on-duty driver within 25 km of the pickup.

The same phone number can hold one citizen account and one driver account.

### No second phone

Use two browser tabs on the computer. With Expo running, open:

- `http://localhost:8081` for the citizen
- `http://127.0.0.1:8081` for the driver

The two addresses matter: tabs on the same address share one login. If the browser has no GPS, press **Set on map** and place yourself by hand, about a kilometre apart.

## System demo drivers

So that a request never sits unanswered while you test, the backend also answers with generated drivers. Their offers come in a little above the recommended fare, a few seconds apart.

They are always marked: a dashed blue **SYSTEM DEMO** badge, a blue truck with an **S** on the map, and a line on the offer saying it was generated for testing. A real driver's offer is listed above them with the green badge. If you accept a system driver, its truck drives the real road route at fast-forward speed and completes the trip on its own.

To see real drivers only:

```powershell
$env:BOTS = 'off'; npm start
```

## Settings

Backend, as environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `4000` | Port the API listens on |
| `NEARBY_RADIUS_KM` | `25` | How far from the pickup a request is shown to drivers |
| `BOTS` | on | `off` removes the system demo drivers |
| `OSRM_URL` | public demo server | Routing server used for paths and travel times |
| `DATABASE_URL` | not set | Postgres connection string. When set, accounts and trips are kept there instead of in the local file |

App: set `EXPO_PUBLIC_API_URL` before `npx expo start` to pin the backend address instead of auto-detecting it.

The recommended fare is `90 + 4.5 × km`, rounded to 5, never under AED 100. The citizen can go down to 60% of it; drivers can offer anything from that floor up.

## Data

Accounts, sessions and trips are stored in `backend/data/db.json`. Passwords are stored hashed. Delete the file to start clean. Trips that were in progress when the server stops are cancelled on the next start.

A hosted server usually wipes its own disk on every restart, so there the file would not last. Set `DATABASE_URL` to a Postgres database and the same data is kept in one table, `satha_store`, instead. `/api/health` reports which one is in use as `storage`.

## Hosted server and APK

To hand the app to people who are not on your Wi-Fi, the backend runs on a host and the app is built as an APK that points at it.

Backend, on any Node host (the values below are for a Render web service):

| Setting | Value |
| --- | --- |
| Root directory | `backend` |
| Build command | `npm install` |
| Start command | `npm start` |
| Environment | `DATABASE_URL` = a Postgres connection string |

The server listens on the `PORT` the host gives it. On a free plan the host puts the server to sleep when nobody uses it; the app waits for it to wake (about a minute) and says so on screen.

APK, built in the cloud with EAS from the `mobile` folder:

1. Put the server address in `mobile/eas.json`, under `build.preview.env.EXPO_PUBLIC_API_URL`.
2. `npx eas-cli@latest login`
3. `npx eas-cli@latest build -p android --profile preview`

The build page gives a link to the `.apk` file. Anyone can install it on an Android phone.

## What this MVP leaves out

- **Payment**: cash to the driver. No card or wallet.
- **Notifications**: the app has to be open to receive requests and offers. No push.
- **Background location**: the driver's position is shared while the app is on screen.
- **Phone verification**: accounts are phone + password, with no SMS code.
- **Scale**: one server process that keeps everything in memory and saves it as one JSON document (a file, or one Postgres row). Swap `backend/store.js` for real tables before real traffic.
- **Map services**: map tiles (OpenStreetMap), routing (OSRM demo server) and place search (Photon, Nominatim) are free public services meant for light use. For production, point them at a paid provider or your own servers: the tile URL is in `mobile/src/components/mapHtml.ts`, the rest in `backend/geo.js`.
