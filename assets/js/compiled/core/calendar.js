(() => {
  const DAY_MS = 864e5;
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const dateMs = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
  const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
  const isoWeekday = (ms) => (new Date(ms).getUTCDay() + 6) % 7 + 1;
  function nextMonday(iso) {
    const ms = dateMs(iso);
    return isoDate(ms + (8 - isoWeekday(ms)) % 7 * DAY_MS);
  }
  const localToday = (d = /* @__PURE__ */ new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function defaultCalendar(start, startSource = "auto-default") {
    return { workingDays: [1, 2, 3, 4, 5], hoursPerDay: 8, dayStart: 8, holidays: [], start, startSource, source: "auto-default" };
  }
  function workCalendar(cal) {
    const work = new Set((cal.workingDays || []).filter((d) => d >= 1 && d <= 7));
    if (!work.size) [1, 2, 3, 4, 5].forEach((d) => work.add(d));
    const holidays = new Set(cal.holidays || []);
    const hours = cal.hoursPerDay > 0 ? cal.hoursPerDay : 8;
    const dayStart = cal.dayStart >= 0 ? cal.dayStart : 8;
    const works = (ms) => work.has(isoWeekday(ms)) && !holidays.has(isoDate(ms));
    const origin = dateMs(cal.start);
    const days = [];
    const back = [];
    let cursor = origin, rear = origin - DAY_MS;
    const grow = (k) => {
      while (days.length <= k) {
        if (works(cursor)) days.push(cursor);
        cursor += DAY_MS;
      }
    };
    const growBack = (k) => {
      while (back.length <= k) {
        if (works(rear)) back.push(rear);
        rear -= DAY_MS;
      }
    };
    const dayMs = (k) => {
      if (k < 0) {
        growBack(-1 - k);
        return back[-1 - k];
      }
      grow(k);
      return days[k];
    };
    const indexOfMs = (ms) => {
      if (ms < origin) {
        let k = 0;
        while (dayMs(k - 1) >= ms) k--;
        return k;
      }
      while (!days.length || days[days.length - 1] < ms) grow(days.length);
      let lo = 0, hi = days.length - 1;
      while (lo < hi) {
        const m = lo + hi >> 1;
        if (days[m] < ms) lo = m + 1;
        else hi = m;
      }
      return lo;
    };
    const eps = 1e-6;
    const splitStart = (off) => {
      const k = Math.floor(off + eps);
      return [k, Math.max(0, off - k)];
    };
    const splitEnd = (off) => {
      const k = Math.ceil(off - eps) - 1;
      return [k, Math.min(1, off - k)];
    };
    const clock = (k, f) => {
      const min = Math.round((dayStart + f * hours) * 60);
      return `${isoDate(dayMs(k))}T${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;
    };
    return {
      hours,
      isWorking: (iso) => works(dateMs(iso)),
      offsetOf: (iso) => indexOfMs(dateMs(iso)),
      /** Offset at the end of a date: the morning offset plus one when the date is a working day. */
      endOffsetOf: (iso) => indexOfMs(dateMs(iso) + DAY_MS),
      startDate: (off) => isoDate(dayMs(splitStart(off)[0])),
      finishDate: (off) => isoDate(dayMs(splitEnd(off)[0])),
      startTime: (off) => clock(...splitStart(off)),
      finishTime: (off) => clock(...splitEnd(off)),
      /** Calendar days since the project start, as a fraction, for drawing. A working day fills its whole column. */
      toCalendar: (off, end = false) => {
        const [k, f] = end ? splitEnd(off) : splitStart(off);
        return (dayMs(k) - origin) / DAY_MS + f;
      },
      fromCalendar: (d) => {
        const day = Math.floor(d + eps);
        const ms = origin + day * DAY_MS;
        const k = indexOfMs(ms);
        return works(ms) ? k + (d - day) : k;
      },
      origin: isoDate(origin)
    };
  }
  Object.assign(window, { WEEKDAYS, DAY_MS, dateMs, isoDate, isoWeekday, nextMonday, localToday, defaultCalendar, workCalendar });
})();
