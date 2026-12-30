# Console controls — slice 2: toggles and Settings autosave (2026-12-30)

Dashboard checkboxes are toggles. Settings switches save on change, stay disabled
until the server responds, and roll back if the write fails. Save Settings remains
for port, host, session limits, and tools mode.

**Verified** on the `/tmp/ocproxy` copy: Settings had no checkboxes. Turning
Collect Prometheus Metrics off disabled the switches, wrote `metrics: false`, then
the switch was restored to on.
