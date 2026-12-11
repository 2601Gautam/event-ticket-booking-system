"""Render the Phase 4 stress plots from the committed trial summaries."""
import json
import statistics
import sys
from pathlib import Path

import matplotlib.pyplot as plt


def grouped(rows, keys):
    groups = {}
    for row in rows:
        key = tuple(row[field] for field in keys)
        groups.setdefault(key, []).append(row)
    return groups


def mean(rows, path):
    values = []
    for row in rows:
        value = row
        for key in path.split("."):
            value = value.get(key) if value is not None else None
        if value is not None:
            values.append(value)
    return statistics.mean(values) if values else None


def plot(ax, groups, field, title, y_label, x_label="Virtual users"):
    for label, points in groups.items():
        data = [(x, mean(rows, field)) for x, rows in sorted(points.items())]
        data = [(x, y) for x, y in data if y is not None]
        if data:
            ax.plot(*zip(*data), marker="o", label=label)
    ax.set(title=title, xlabel=x_label, ylabel=y_label)
    ax.grid(alpha=0.2)
    if ax.lines:
        ax.legend(fontsize=8)


def series(rows, label, value):
    result = {}
    for (name, x), trials in grouped(rows, (label, value)).items():
        result.setdefault(name, {})[x] = trials
    return result


def save(fig, directory, filename):
    fig.savefig(directory / filename, dpi=160, bbox_inches="tight")
    plt.close(fig)


def main():
    local_path, staging_path, output = map(Path, sys.argv[1:])
    output.mkdir(parents=True, exist_ok=True)
    local = json.loads(local_path.read_text(encoding="utf-8"))["results"]
    staging = json.loads(staging_path.read_text(encoding="utf-8"))["results"] if staging_path.exists() else []
    ramp = series([r for r in local if r["name"] == "progression"], "workload", "users")
    fig, panel = plt.subplots(2, 3, figsize=(14, 8), layout="constrained")
    for ax, (field, title, unit) in zip(panel.flat, [
        ("throughput", "Completed throughput", "Requests/s"),
        ("latency.p95", "Tail latency (p95)", "ms"),
        ("latency.p99", "Tail latency (p99)", "ms"),
        ("unexpectedRate", "Unexpected error rate", "Fraction of requests"),
        ("sampledLockWaiterSeconds", "Estimated aggregate time spent waiting on locks", "Waiter-seconds/trial"),
        ("lockStatement.p95", "Locking statement latency (p95)", "ms, includes query work"),
    ]):
        plot(ax, ramp, field, title, unit)
        ax.set_xscale("log")
    fig.suptitle("Phase 4 local load progression · mean of measured trials")
    save(fig, output, "phase4-load.png")

    pools = series([r for r in local if r["name"] == "pool-comparison"], "workload", "pool")
    fig, panel = plt.subplots(1, 3, figsize=(13, 4), layout="constrained")
    for ax, (field, title, unit) in zip(panel, [
        ("throughput", "Pool size and throughput", "Requests/s"),
        ("latency.p95", "Pool size and HTTP latency", "p95 ms"),
        ("transaction.p95", "Pool size and transaction latency", "p95 ms"),
    ]):
        plot(ax, pools, field, title, unit, "Connections per API process")
    save(fig, output, "phase4-pool.png")

    if staging:
        parity = {
            "Local Docker": {x[0]: rows for x, rows in grouped(
                [r for r in local if r["name"] == "cloud-parity"], ("users",)).items()},
            "Neon staging": {x[0]: rows for x, rows in grouped(staging, ("users",)).items()},
        }
        fig, panel = plt.subplots(1, 2, figsize=(9, 4), layout="constrained")
        plot(panel[0], parity, "throughput", "Bounded mixed workload", "Requests/s")
        plot(panel[1], parity, "latency.p95", "Bounded mixed workload", "p95 ms")
        save(fig, output, "phase4-local-staging.png")


if __name__ == "__main__":
    main()
