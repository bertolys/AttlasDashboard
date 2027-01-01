// Door alerts, normally open doors (alerts.normally_open_doors) and the "Occupied" label.
// Demo: the office door is an interior door (alerts), the bathroom door is normally open, the
// basement door is an exterior door. All three are open.
const BATH = "binary_sensor.bathroom_door";
const BATH_MOTION = "binary_sensor.bathroom_motion";

export default async ({ open, check }) => {
  const tile = (p, room) => p.page.locator(".tile", { has: p.page.locator(`.name:text-is("${room}")`) });
  const has = async (loc, sel) => (await loc.locator(sel).count()) > 0;

  // Alerts view
  let p = await open("alerts");
  const alerts = async () => (await p.text(".main")).join(" ");
  check("open interior door still raises an alert", /Office door open/.test(await alerts()));
  check("open exterior door still raises a warning", /Basement door open/.test(await alerts()));
  check("open normally open door raises no alert", !/Bathroom door open/.test(await alerts()));
  await p.config((c) => c.alerts.interior_doors.push("binary_sensor.bathroom_door"));
  check("normally open wins over interior", !/Bathroom door open/.test(await alerts()));
  await p.config((c) => c.alerts.exterior_doors.push("binary_sensor.bathroom_door"));
  check("exterior wins over normally open", /Bathroom door open/.test(await alerts()));
  await p.config((c) => { c.alerts.exterior_doors.pop(); c.alerts.normally_open_doors = []; });
  check("without the option the interior door alerts (as before)", /Bathroom door open/.test(await alerts()));
  await p.config((c) => { c.alerts.normally_open_doors = ["binary_sensor.bathroom_door"]; });
  await p.set(BATH, "unavailable");
  check("an unavailable normally open door is still reported", /Door \(Bathroom\)/.test(await alerts()), (await alerts()).slice(0, 400));
  check("alerts: no page errors", !p.errors.length, p.errors.join(" | "));
  await p.close();

  // Room view: tile and status strip
  p = await open("room-bathroom");
  const door = p.page.locator(".dev", { has: p.page.locator('.txt b:text-is("Door")') });
  const cls = async () => (await door.getAttribute("class")).split(/\s+/);
  check("open normally open door: neutral tile that still says Open", !(await cls()).includes("open") && /Open/.test(await door.textContent()), (await cls()).join(" "));
  check("no sensor detects: no Occupied chip", !(await has(p.page, ".schip.occ")));
  await p.set(BATH, "off");
  check("closing the door does not set Occupied", !(await has(p.page, ".schip.occ")) && /Closed/.test(await door.textContent()));
  await p.set(BATH_MOTION, "on");
  check("motion sensor on: Occupied chip names the sensor", /Occupied\s*Motion/.test((await p.text(".schip.occ")).join("")), (await p.text(".schip")).join(" | "));
  await p.set(BATH, "on");
  check("Occupied stays with the door open (sensor only)", await has(p.page, ".schip.occ"));
  const more = p.page.evaluate(() => new Promise((ok) => window.addEventListener("hass-more-info", (e) => ok(e.detail.entityId), { once: true })));
  await p.page.locator(".schip.occ").click();
  check("tapping the chip opens the sensor", (await more) === BATH_MOTION);
  await p.set(BATH_MOTION, "unavailable");
  check("unavailable sensor: no label", !(await has(p.page, ".schip.occ")));
  await p.config((c) => { c.alerts.normally_open_doors = []; });
  check("without the option the open tile is amber (as before)", (await cls()).includes("open"));
  check("room: no page errors", !p.errors.length, p.errors.join(" | "));
  await p.close();

  // Floor page: label per room
  p = await open("floor-first");
  check("bathroom tile: no door badge", !(await has(tile(p, "Bathroom"), ".badge")));
  check("office tile: door badge stays", await has(tile(p, "Office"), ".badge"));
  await p.set(BATH_MOTION, "on");
  check("bathroom tile: Occupied label", /Occupied/.test(await tile(p, "Bathroom").textContent()));
  check("office has no sensor: no label", !(await has(tile(p, "Office"), ".lchip.occ")));
  await p.close();

  p = await open("floor-ground");
  check("living room: presence sensor on, Occupied label", await has(tile(p, "Living room"), ".lchip.occ"));
  await p.set("binary_sensor.doorbell_person", "on");
  check("occupancy_entities leaves the doorbell sensor out", !(await has(tile(p, "Entrance"), ".lchip.occ")));
  await p.set("binary_sensor.entrance_motion", "on", { device_class: "motion" });
  check("occupancy_entities: the listed sensor sets the label", await has(tile(p, "Entrance"), ".lchip.occ"));
  await p.config((c) => { c.rooms.find((r) => r.id === "garage").occupancy_entities = ["binary_sensor.extra_occupancy"]; });
  await p.set("binary_sensor.extra_occupancy", "on", { device_class: "occupancy" });
  check("occupancy_entities: a sensor without a tile works and re-renders", await has(tile(p, "Garage"), ".lchip.occ"));
  await p.close();

  // Security counts, page and Home card
  p = await open("security");
  const count = async () => (await p.text(".sec-grid .row .n")).find((t) => /closed/.test(t));
  check("security: normally open is not counted as open or closed", /^2 open · \d+ closed · 1 normally open · 1 n\/a$/.test(await count()), await count());
  const row = p.page.locator(".srow", { hasText: "Bathroom · Open" });
  check("security: the row is neutral and explained", (await row.count()) === 1 && /normal for this door/.test(await row.textContent()) && (await row.getAttribute("class")).trim() === "srow");
  check("security: hero shows the same open count", /· 2 open ·/.test((await p.text(".hero p")).join("")), (await p.text(".hero p")).join(""));
  await p.close();
  p = await open("home");
  check("home security card: same open count", (await p.text("button.n")).some((t) => /· 2 \/ \d+ open/.test(t)), (await p.text("button.n")).join(" | "));
  await p.close();

  // Phone: the busiest tile (light chip, label and badge together) must not clip its name.
  p = await open("floor-first", 390, 844);
  await p.config((c) => { c.rooms.find((r) => r.id === "office").occupancy_entities = ["binary_sensor.bathroom_motion"]; });
  await p.set(BATH_MOTION, "on");
  const fit = await tile(p, "Office").evaluate((el) => {
    const r = (s) => el.querySelector(s).getBoundingClientRect();
    const t = el.getBoundingClientRect();
    return { chipsBottom: r(".tright").bottom, infoTop: r(".info").top, infoBottom: r(".info").bottom, tileBottom: t.bottom, chips: el.querySelectorAll(".tright > *").length };
  });
  check("phone: label, light chip and badge fit above the room name", fit.chips === 3 && fit.chipsBottom <= fit.infoTop + 1 && fit.infoBottom <= fit.tileBottom, JSON.stringify(fit));
  await p.close();
};
