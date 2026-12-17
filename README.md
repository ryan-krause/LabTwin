# Ending "Fridge Archaeology": What This Tool Solves For

A lightweight cold-storage inventory tool designed to stop wasted searches, prevent avoidable reagent mistakes, and flag shortages early—paired with an optional 3D digital twin for rehearsing workflows and a 2-week single-fridge pilot plan.

> [!IMPORTANT]
> **Scope & Boundary — Discovery R&D Bench Aid (Non-GxP):**
> Built to cut cold-storage search time and prevent avoidable reagent waste in discovery R&D—**not** a clinical or regulated GxP system of record. Thermal and custody logs support daily bench hygiene; any regulated use would require authenticated sign-off, immutable audit controls, and QA governance.

---

## 1. Find Any Vial Before Opening the Door

**Solves for:** Wasted search time, long door-open periods, and misplaced vials.

The app mirrors your physical **shelf → rack → box → grid** layout and supports instant search—so you know the exact slot before you touch the handle.

![Visual shelf, box, and grid map](docs/overview-media/fridge_browse_s1.png)

<details>
<summary><strong>More view:</strong> Instant search across the full inventory</summary>

![Instant search across inventory](docs/overview-media/fridge_search.png)

</details>

---

## 2. Prevent Bench Mistakes Without Slowing Down

**Solves for:** Running short of reagent mid-experiment, wrong-zone storage errors, gloved-hand friction, and silent inventory drift.

- **Pre-run volume check:** Confirms sufficient remaining volume before checkout so you don't start an experiment short.
- **Guided return:** Shows occupied slots grayed out and warns immediately if a vial is aimed at the wrong temperature zone.
- **Gloved-hand ergonomics:** Built for a dedicated fridge-side tablet or scanner (not personal phones in gloves), with 1-tap return-to-home-slot and multi-vial batch checkout prioritized for rollout.
- **Drift & false-alarm recovery:** Ice-bucket/override handling prevents false thermal lockouts, and a 5-minute weekly physical spot-check reconciles skipped scans or dead volume.

![Vial detail record showing remaining volume, exposure tracking, and supplier lead time](docs/overview-media/fridge_vial_detail.png)

<details>
<summary><strong>More views:</strong> Pre-checkout volume check &amp; guided wrong-zone warning</summary>

#### Pre-checkout volume check
![Pre-checkout volume check blocking checkout when remaining volume is insufficient](docs/overview-media/fridge_plate_volume_block.png)

#### Guided return grid with temperature-zone warning
![Guided return grid warning when a vial is directed to the wrong temperature zone](docs/overview-media/fridge_guided_checkin_warning.png)

</details>

### Right at the Fridge on Mobile / Tablet

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/overview-media/fridge_phone_browse.png" alt="Mobile view showing shelf tabs, box grid, and bottom Scan button" width="270"/><br/>
      <strong>At the fridge:</strong> Thumb-friendly map with a sticky <em>Scan vial</em> QR button.
    </td>
    <td align="center" width="50%">
      <img src="docs/overview-media/fridge_phone_qr_label.png" alt="Mobile view showing quick check-out and QR sticker" width="270"/><br/>
      <strong>QR stickers:</strong> Scan any tube to open its record.
    </td>
  </tr>
</table>

---

## 3. Catch Compromised Stock & Shortages Early

**Solves for:** Accidentally using degraded reagents and discovering stockouts after it's too late to reorder.

- **Quarantine overlay:** Tracks cumulative room-temperature exposure and freeze-thaw cycles, blocks checkout on breached vials, and highlights their exact location in red for fast removal.
- **Predictive reorder:** Compares upcoming scheduled demand (fed from a team schedule/ELN calendar, or simple par-level fallback) against supplier restock lead times so reorders happen days before a stockout.

![Quarantine red location overlay pinpointing compromised vials on the fridge map](docs/overview-media/fridge_quarantine_overlay.png)

<details open>
<summary><strong>Predictive reorder view:</strong> Multi-day forecasts vs. supplier restock lead times</summary>

![Multi-day reorder forecasts comparing upcoming demand against supplier restock lead times](docs/overview-media/fridge_reorder_tab.png)

</details>

---

## 4. Scenario Rehearsal & 2-Week Real-World Pilot

**Solves for:** Committing to heavy enterprise inventory software or unproven lab habits without real-bench ROI data.

An optional **3D digital twin** lets the team rehearse workflow scenarios and utilization assumptions before a live test—not as a substitute for real-bench proof, but to spot bottlenecks early.

![Looping 3D lab digital twin animation rehearsing workflows and utilization scenarios](docs/overview-media/labtwin_3d_sandbox.gif)

> [!TIP]
> **Why a 2-week single-fridge pilot (instead of buying heavy LIMS today)?**
> Off-the-shelf inventory suites often stall at the fridge due to slow desktop workflows and high setup overhead. A 2-week pilot on one shared fridge gives hard **keep / kill criteria**—actual scan compliance %, search-time saved, and avoided wasted-reagent cost—before deciding whether to keep, expand, or retire it.

### Day-0 Rollout Reality

| Operational Area | Pilot Plan |
| :--- | :--- |
| **Cold-storage labels** | Cryo-resistant label stock and thermal-transfer printer tested for frosted tubes. |
| **Migration & receiving** | Bulk CSV import for existing boxes plus quick scan-in for incoming deliveries. |
| **Device & identity** | Dedicated fridge-side tablet/scanner with lightweight SSO or badge session sign-in (replacing open free-text names). |
| **Core vial metadata** | Target, lot, expiration date, volume, temperature zone, and supplier lead time. |
| **Drift recovery** | 5-minute weekly physical spot-check reconciles skipped scans and dead volume without stalling live work. |

---

## Running Locally & Developer Documentation

- **Setup, build, tests, and architecture:** See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
- **Offline standalone HTML version (single-file pre-read):** [public/team-overview.html](public/team-overview.html).
