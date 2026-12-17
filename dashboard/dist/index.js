(function () {
  "use strict";
  // Hermes Quota Dashboard plugin — provider quota cards for OpenCode Go,
  // Antigravity and Grok, using the same sources as the gateway /usage card.
  const SDK = window.__HERMES_PLUGIN_SDK__;
  if (!SDK || !window.__HERMES_PLUGINS__) return;

  const React = SDK.React;
  const hooks = SDK.hooks;
  const h = React.createElement;
  const useState = hooks.useState;
  const useEffect = hooks.useEffect;
  const useCallback = hooks.useCallback;

  const API_URL = "/api/plugins/quota-dashboard/overview";
  const fetchJSON = SDK.fetchJSON || function (url) {
    return fetch(url, { credentials: "same-origin" }).then(function (res) {
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      return res.json();
    });
  };

  function statusFor(used) {
    const n = Number(used) || 0;
    if (n >= 100) return "critical";
    if (n >= 80) return "high";
    if (n >= 50) return "warn";
    return "good";
  }

  function worstUsed(provider) {
    return (provider.windows || []).reduce(function (max, w) {
      return Math.max(max, Number(w.used_percent) || 0);
    }, 0);
  }

  function formatRelative(iso) {
    if (!iso) return "";
    const target = new Date(iso).getTime();
    if (!Number.isFinite(target)) return "";
    const diff = target - Date.now();
    if (diff <= 0) return "now";
    const mins = Math.round(diff / 60000);
    if (mins < 60) return mins + "m";
    const hours = Math.floor(mins / 60);
    const rem = mins % 60;
    if (hours < 24) return rem ? hours + "h " + rem + "m" : hours + "h";
    const days = Math.floor(hours / 24);
    const hRem = hours % 24;
    return hRem ? days + "d " + hRem + "h" : days + "d";
  }

  function formatLocal(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    try {
      return new Intl.DateTimeFormat(undefined, {
        weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
      }).format(d);
    } catch (e) {
      return d.toLocaleString();
    }
  }

  function useQuota() {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(function () {
      setLoading(true);
      setError(null);
      return Promise.resolve()
        .then(function () { return fetchJSON(API_URL); })
        .then(function (result) { setData(result); })
        .catch(function (err) { setError(err && err.message ? err.message : String(err)); })
        .finally(function () { setLoading(false); });
    }, []);

    useEffect(function () {
      load();
      const timer = setInterval(load, 60000);
      return function () { clearInterval(timer); };
    }, [load]);

    return { data: data, error: error, loading: loading, refresh: load };
  }

  function Bar(props) {
    const used = Math.max(0, Math.min(100, Number(props.used) || 0));
    const time = props.time == null ? null : Math.max(0, Math.min(100, Number(props.time)));
    return h("div", {
      className: "qd-bar",
      role: "img",
      "aria-label": Math.round(used) + "% used"
    },
      h("div", { className: "qd-fill " + statusFor(used), style: { width: used + "%" } }),
      time == null ? null : h("div", {
        className: "qd-marker",
        style: { left: time + "%" },
        title: Math.round(time) + "% of window elapsed"
      })
    );
  }

  function ProviderCard(props) {
    const provider = props.provider;
    const windows = provider.windows || [];
    return h("section", { className: "qd-card" },
      h("header", { className: "qd-card-head" },
        h("div", { className: "qd-provider" },
          h("span", { className: "qd-dot " + statusFor(worstUsed(provider)) }),
          h("span", { className: "qd-provider-name" }, provider.title),
          provider.plan ? h("span", { className: "qd-plan" }, provider.plan) : null
        )
      ),
      windows.map(function (w) {
        const used = Math.max(0, Math.min(100, Number(w.used_percent) || 0));
        return h("div", { className: "qd-window", key: w.label },
          h("div", { className: "qd-window-head" },
            h("span", { className: "qd-window-label" }, w.label),
            h("span", { className: "qd-window-pct" }, Math.round(used) + "% used")
          ),
          h(Bar, { used: used, time: w.time_percent }),
          w.reset_at ? h("div", { className: "qd-reset" },
            "resets in " + formatRelative(w.reset_at) + " · " + formatLocal(w.reset_at)
          ) : null
        );
      })
    );
  }

  function QuotaPage() {
    const q = useQuota();
    const providers = (q.data && q.data.providers) || [];
    return h("div", { className: "qd-page" },
      h("header", { className: "qd-page-head" },
        h("div", null,
          h("h1", { className: "qd-title" }, "Model & Provider Quotas"),
          h("p", { className: "qd-sub" },
            "OpenCode Go · Antigravity · Grok — live quota windows and pace markers"
          )
        ),
        h("button", {
          className: "qd-refresh",
          onClick: q.refresh,
          disabled: q.loading,
          type: "button"
        }, q.loading ? "Refreshing…" : "Refresh")
      ),
      q.error ? h("div", { className: "qd-error" }, "Could not load quota data: " + q.error) : null,
      q.loading && !q.data ? h("div", { className: "qd-loading" }, "Loading quota…") : null,
      providers.length ? h("div", { className: "qd-grid" },
        providers.map(function (provider) {
          return h(ProviderCard, { key: provider.id, provider: provider });
        })
      ) : (!q.loading ? h("div", { className: "qd-empty" }, "No quota data available right now.") : null)
    );
  }

  function QuotaSidebar() {
    const q = useQuota();
    const providers = (q.data && q.data.providers) || [];
    return h("div", { className: "qd-side" },
      h("div", { className: "qd-side-head" },
        h("span", null, "Quota"),
        h("a", { href: "/quota", className: "qd-side-link" }, "View all →")
      ),
      providers.length ? providers.map(function (provider) {
        const summary = (provider.windows || []).map(function (w) {
          return w.label + " " + Math.round(Number(w.used_percent) || 0) + "%";
        }).join(" · ");
        return h("a", { key: provider.id, href: "/quota", className: "qd-side-row" },
          h("div", { className: "qd-side-title" },
            h("span", { className: "qd-dot " + statusFor(worstUsed(provider)) }),
            provider.title
          ),
          h("div", { className: "qd-side-windows" }, summary)
        );
      }) : h("div", { className: "qd-side-empty" }, q.error ? "Unavailable" : "Loading…")
    );
  }

  window.__HERMES_PLUGINS__.register("quota-dashboard", QuotaPage);
  window.__HERMES_PLUGINS__.registerSlot("quota-dashboard", "sidebar", QuotaSidebar);
})();
