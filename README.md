# LabSim

A browser-based R&D lab simulation using React, TypeScript, React Three Fiber and a standalone discrete-event simulation core. Original procedural art uses clean, low-poly equipment, muted laboratory colors and an isometric cutaway view, inspired by the readability of Big Pharma.

## Run

```sh
npm install
npm run dev
npm test
npm run build
```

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
