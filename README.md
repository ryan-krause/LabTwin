# LabSim

A browser-based R&D lab simulation using React, TypeScript, React Three Fiber and a standalone discrete-event simulation core. Original procedural art uses clean, low-poly equipment, muted laboratory colors and an isometric cutaway view, inspired by the readability of Big Pharma.

## Run

Use Node 22.13 or newer. Install dependencies with `npm install`, then run these in separate terminals from the project root:

```sh
# Terminal 1: standalone inventory API (http://127.0.0.1:3001)
npm run server

# Terminal 2: frontend (http://127.0.0.1:5173)
npm run dev
```

Vite forwards `/api` requests to the independent Node server. Frontend reloads do not restart the API. Run `npm test` for the simulation, database and HTTP integration tests.

### Build and run

```sh
npm run build
# Terminal 1: compiled Node API, with no Vite or tsx runtime dependency
npm start
# Terminal 2: preview built frontend, forwarding /api to the Node API
npm run preview
```

The build writes frontend files to `dist/` and the Node API to `dist-server/`. For deployment, run `npm start` with production dependencies installed, serve `dist/` through a static web server, and route `/api` to the Node service on the same public origin. Persist the API's database directory across restarts. Vite preview is for local build verification.

The API binds to `127.0.0.1:3001` by default. Set `FRIDGE_API_HOST` and `FRIDGE_API_PORT` (or `PORT`) on the API process to change the listener. Set `FRIDGE_API_ORIGIN` on Vite to proxy to a different API address. When running both on the same computer, setting the same `FRIDGE_API_PORT` for both processes also works. `GET /api/health` reports process health; inventory endpoints open and validate their databases when used. SIGINT/SIGTERM stop accepting new connections, allow in-flight requests to finish, and close SQLite connections.

Database and label settings belong to the **API process**: `FRIDGE_DB`, `FRIDGE_SEED`, `FRIDGE_SIMULATION_DB` (default `data/simulation-fridge.sqlite`) and `FRIDGE_PHONE_ORIGIN`. Frontend network settings belong to **Vite**: `FRIDGE_HOST`, `FRIDGE_TLS_KEY` and `FRIDGE_TLS_CERT`.

## Antibody Fridge MVP

Start the API and frontend as described above. Open the standalone inventory at `/fridge.html?mode=pilot`. On localhost, the bare `/fridge.html` page shows the shared LabSim inventory. For a local build, run `npm start` alongside `npm run preview`; preview serves both pages and forwards inventory requests to the API.

- Search by antibody, target, lot, vial ID, rack, or slot. A vial record shows its location or current holder, remaining volume, and custody history.
- Open **QR label** on a vial and download its PNG. The code links directly to that vial using the address where the label was generated. In the web app, **Scan vial** offers a live camera, QR photo capture, and manual vial ID entry. A supported phone's native camera can also open URL labels.
- Check a vial out under your name. Record the experiment ID and used volume. Check remaining stock in at its physical slot, or confirm disposal. The SQLite transaction records each successful action and its timestamp. Occupied slots, stale edits, and overdrafts are rejected.
- The default database is `data/fridge.sqlite`, seeded on first launch with nine fictional vials. To use an Excel export in a separate SQLite file, run `FRIDGE_DB=data/pilot.sqlite FRIDGE_SEED=empty npm run server` and use **Import CSV**. Match the downloadable template, use one row per vial, and enter volume in µL. The import adds vials atomically and rejects duplicate IDs or occupied slots. Operator names are self-entered for local evaluation.

### Phone pilot

Keep `npm run server` running. On the same trusted Wi-Fi, run `FRIDGE_HOST=0.0.0.0 npm run dev` and open `http://<Mac-LAN-IP>:5173/fridge.html` on the phone. Use **QR photo** to capture a label through the device camera. For the in-page live camera on a phone, serve the LAN address over HTTPS with a certificate trusted by the phone. Set `FRIDGE_TLS_KEY` and `FRIDGE_TLS_CERT` to the local key and certificate paths when starting Vite. Set `FRIDGE_PHONE_ORIGIN` on the API process to the reachable LAN origin, or save it as one line in `data/fridge-phone-origin.txt`. Shared LabSim labels generated on localhost then use the LAN address. Generate standalone pilot labels from the address serving that pilot database. Regenerate labels if the Wi-Fi address changes. Keep this local pilot on a trusted network.

### Evaluate in LabSim

Select **QR-assisted**, leave **Automate operator actions** off, and run. Confirm each pending task in LabSim or open **Fridge inventory** in its header to confirm the task from a browser. On the phone, open `/fridge.html?mode=simulation` on the LAN address and choose the pending vial or scan its code from the simulation inventory. The phone acts for the assigned scientist. Checkouts, uses, returns, and disposals all go through LabSim's custody rules and appear in the same SQLite inventory. Keep the LabSim tab open so it can process the phone confirmations.

The shared simulation inventory uses `data/simulation-fridge.sqlite`. Opening or reloading LabSim, using **Reset simulation**, switching policies, or applying assumptions starts a new run and restores the nine demo vials, clearing that run's custody history and pending tasks. Pausing, resuming, refreshing only the fridge, and running **Compare policies** preserve the current run. Use one LabSim tab per shared run. The standalone **Pilot inventory** still uses its own SQLite file and records independent checkouts across refreshes and server restarts.

Use **Edit assumptions** to enter observed spreadsheet and QR search times, scan and form-entry times, and action completion rates. **Compare policies** reports experiment throughput, search and operator time, accuracy, misplaced returns, skipped actions, and rejected inventory actions. A missed checkout can leave later use and return actions blocked by the inventory record. An accepted check-in records the slot. Quantity changes are captured by use and disposal actions. LabSim still models physical work continuing after an inventory update fails.

## Prototype scope

Three scientists retrieve antibodies, prepare assays, queue for a two-slot reader, consume 25 µL, and return or discard vials. Nine individually identified vials have lots, storage slots, quantities, holders and reservations. The fridge serializes retrieval access. Staff follow simplified aisle routes; collision avoidance, return access contention, reagent stability and scientific outcome models are future work.

The core (`src/simulation/engine.ts`) has no rendering, browser or React dependencies. A Web Worker owns interactive simulation state. The same core runs batch comparisons in Node. Simulated time and seeded random search durations are independent of render frame rate. Physical events and recorded actions are separately identified in the custody log. Physical location and volume are separate from inventory-record location and volume.

## Workflow assumptions (v0.2)

Open **Workflow assumptions** to edit the inputs used by both interactive runs and policy comparisons. Applying settings validates them, restarts the run, and stores the configuration locally in the browser. JSON import/export supports sharing exact assumptions. No lab observations have been supplied; all defaults remain uncalibrated, even when observation notes are added.

- Manual and QR search durations: uniform distributions with configurable minimum/maximum.
- QR scan and phone-entry time: separate configurable durations. Each scheduled action incurs its duration even if later skipped. Additional interactive waiting is excluded from modeled operator effort.
- QR completion probability: automated mode samples an independent keyed draw for each checkout, consumption and return/disposal step. Interactive users can confirm or skip explicitly.
- Manual updates: a configurable probability at each lifecycle step; completed updates incur the configured entry time. Default is zero, preserving the original untracked baseline. Manual data entry is automated; it does not open a user prompt.
- Misplaced returns: a configurable probability places a remaining vial in an available incorrect slot. Occupied home slots also cause an alternate return. Actual and recorded slots are separate. Successful return confirmations record the actual slot; they do not force the vial back into its home slot. Stale slot records add a configurable search penalty. A successful search finds the vial, but does not implicitly correct its record.
- Equipment: configurable preparation time, processing time and reader capacity (1–3).
- Comparisons: configurable horizon (5–120 minutes), replications (5–100), and base seed.

### Repeated-run comparisons

Each replication pairs the policies at the same seed, using task-keyed draws for search, return and per-step completion. This avoids changing all later randomness merely because one policy schedules events in a different order. Draws are keyed by scientist and experiment index, not calendar time.

Results show policy means, observed run ranges, and approximate two-sided 95% Student-t intervals for the paired mean differences (QR minus manual). Critical values use a table through 30 degrees of freedom and conservative bounds above it. These intervals represent Monte Carlo sampling variation under fixed inputs, not uncertainty in real lab behavior or proof of operational benefit. Each metric has an individual interval; no multiple-comparison correction is applied.

Exports contain model version, exact inputs, notes, seed per replication, raw per-run metrics and aggregate estimates. Interactive exports contain full state and custody history. Import/resume of an interactive run is not supported.

### Model boundaries

There are 675 µL initially, enough for 27 assays. No replenishment occurs; long runs converge after depletion and can obscure policy differences. Search metrics include the full duration of searches started before the horizon. Operator effort similarly counts full scheduled action durations, including an action that crosses the horizon. Accuracy is measured at the horizon and includes transient mismatches while confirmations are pending. It requires physical and recorded quantity/location to agree, plus slot when stored.

Task allocation currently uses physical availability to select a vial; failed searches for an unavailable vial, inaccurate stock selection, and experiments blocked by phantom inventory are not modeled. Staff movement follows fixed aisles with no collision avoidance, fridge returns do not contend for access, and experiment outcomes, reagent stability, temperature excursions and sensor failures are outside this version. All scientific identifiers and staff are fictional.

### Collecting calibration evidence

The downloadable `public/observation-template.json` is a blank collection structure. For each workflow, measure search from arriving at the fridge until locating the correct vial. Measure QR/app actions separately from walking, preparation and instrument waits. Record completed versus offered update opportunities and misplaced versus total nonempty returns. Include the number of observations, dates, lab context and reasons for exclusions. Compare several plausible parameter sets until enough observations exist to characterize distributions. Avoid treating observed minimum/maximum values as well-estimated distribution bounds from a small sample.

Tests cover configuration validation, material conservation, custody, slot uniqueness, completion probabilities at 0 and 1, equipment contention, reproducibility across time-step sizes, and paired comparisons with identical policies.


## Lab layout and equipment

LabSim represents a small research wet lab with a wet-lab module and separate cell culture and chemistry support rooms opening onto a shared corridor. The wet lab has a central bench row, access around its ends, and perimeter equipment. The fridge queue is offset from the central aisle. Use **Floor plan** in the equipment toolbar to inspect entrances and equipment approaches from above. The equipment models are original and simplified. The biosafety cabinet, chemical fume hood, incubator, centrifuge, microscope, and sink can be inspected in the 3D view. The plate reader and antibody fridge remain part of the simulated workflow. The modeled floor plan is illustrative.

- Wet lab planning references describe accessible circulation, shared equipment near benches, and hood placement away from through traffic. [Stanford laboratory design considerations](https://ehs.stanford.edu/manual/laboratory-standard-design-guidelines/laboratory-design-considerations) and [NIH Design Requirements Manual](https://orf.od.nih.gov/TechnicalResources/Documents/DRM/DRM2.108022024.pdf).
- Academic lab inventories group biosafety cabinets, incubators, inverted microscopes, and centrifuges for cell culture and list shared plate readers. [University of Alberta Chemical Biology Core](https://www.ualberta.ca/en/chemistry/facilities-and-resources/chemical-biology-core.html) and [Baylor College of Medicine Beeton Lab](https://www.bcm.edu/research/faculty-labs/christine-beeton-lab/lab-equipment).


The previous scene was an open equipment display with no defined room entrances. The revised concept uses the laboratory module and corridor relationships in Chapter 1 and the bench/equipment zones and clear aisles in Chapter 2, §2.2. Chapter 21 provided the example of specialist support rooms adjoining team laboratory space. The room sizes and equipment positions are LabSim design choices for operator review. Physical door swings, utilities, airflow, and code compliance are outside the model. [Wiley Chapter 1 excerpt](https://catalogimages.wiley.com/images/db/pdf/9780470505526.excerpt.pdf) · [Wiley Chapter 2](https://onlinelibrary.wiley.com/doi/10.1002/9781118633816.ch2) · [Wiley table of contents](https://www.wiley-vch.de/en/areas-interest/natural-sciences/guidelines-for-laboratory-design-978-0-470-50552-6).


## Shared experiment request queue

All workflows enter one arrival-ordered request queue in the simulation. Each antibody target has an arrival stream at the configured per-target rate; flow cytometry, ddPCR, microscopy and H&E each use their configured rate. The first request arrives after one full interval (`3600 / requests per hour` simulated seconds), and subsequent requests use the same interval. A zero rate disables that stream. No experiments are assigned at initialization.

Idle workers take the oldest ready request they are eligible to perform: wet-lab scientists handle antibody assays, while bay staff handle specimen workflows. Antibody targets are no longer tied to particular scientists. Requests wait when staff or material are occupied; exhausted stock is shown as a blocked request. Every workflow appears in **Experiment requests** with its request ID, material, arrival, assignee and current step. The same request ID links antibody custody actions and phone confirmations to the experiment. Completion timestamps and stockout states remain in the queue for the run.
