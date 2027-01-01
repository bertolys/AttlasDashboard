// Every generated view renders on desktop and phone: no page errors, no sideways scrolling.
export default async ({ open, check }) => {
  const first = await open("home");
  const views = await first.views();
  await first.close();
  check("the demo house generates its views", views.length > 20, String(views.length));
  const todo = [["desktop", 1600, 1000], ["phone", 390, 844]].flatMap(([label, w, h]) => views.map((v) => ({ label, w, h, v })));
  const worker = async () => {
    for (let t = todo.shift(); t; t = todo.shift()) {
      const p = await open(t.v, t.w, t.h);
      const title = await p.page.title();
      const width = await p.width();
      check(`${t.label}: ${t.v}`, title === `ATLAS ${t.v}` && !p.errors.length && width <= t.w, `${title}, ${width} px, ${p.errors.join(" | ")}`);
      await p.close();
    }
  };
  await Promise.all([1, 2, 3].map(worker)); // three pages at a time
};
