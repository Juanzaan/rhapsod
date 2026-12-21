// Runs in the head, before first paint: a saved background or a paused
// panel must not flash the defaults first.
(function () {
  var root = document.documentElement;
  if (!root || !root.setAttribute) return;
  try {
    var store = window.localStorage;
    root.setAttribute("data-scene", store.getItem("rhapsod.scene") || "aurora");
    root.setAttribute(
      "data-motion",
      store.getItem("rhapsod.motion") === "paused" ? "paused" : "running",
    );
    var song = store.getItem("rhapsod.color");
    if (
      song &&
      /^#[0-9a-f]{6}$/i.test(song) &&
      !root.style.getPropertyValue("--song")
    )
      root.style.setProperty("--song", song);
  } catch (e) {}
})();
