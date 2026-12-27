async function waitFor(selector: string) {
  for (let i = 0; i < 100; i++) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element) return element;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error("Missing " + selector);
}

async function checkPanel() {
  const form = document.querySelector<HTMLFormElement>('form[method="get"]')!;
  form.requestSubmit();
  const view = await waitFor("[data-view-id]");
  const edit = await waitFor("[data-edit-id]");
  const action = await waitFor("[data-rack-method]");
  const id = 'A&B<"42">';
  const checks = [
    [!document.querySelector("[data-delete-id]"), "disabled delete"],
    [view.dataset.viewId === id && edit.dataset.editId === id, "row IDs"],
    [action.textContent === "Copy & edit", "action label"],
    [action.dataset.rackConfirm === "Copy & edit?", "confirmation"],
    [document.querySelector("tbody")?.textContent?.includes("Research & Development <R&D>"), "cell text"],
  ] as const;
  const failures = checks.filter(([ok]) => !ok).map(([, name]) => name);
  if (failures.length) throw new Error("Refresh failed for " + failures.join(", "));
  view.click();
  const detail = await waitFor("#rack-detail[open]");
  if (detail.querySelector("[data-detail-id-label]")?.textContent !== "#" + id)
    throw new Error("Wrong record opened");
}

checkPanel()
  .then(() => "OK", (error: unknown) => String(error))
  .then((body) => fetch("/result", { method: "POST", body }));
