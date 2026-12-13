"""Run with Python 3 and matplotlib after the lab stops. Preserve raw trial records."""
from pathlib import Path
import csv
import json
import statistics as st
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


root = Path(__file__).resolve().parent
raw = root / "raw"
def read(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]

def table(name, rows):
    with (root / name).open("w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]),lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

sets = {}
workers = []
for path in sorted(raw.glob("run-*.jsonl")) + sorted(raw.glob("after-validation-*.jsonl")):
    if path.stem == "run-fixed-2" and (raw/"repeat-fixed-2.jsonl").exists():
        path = raw / "repeat-fixed-2.jsonl"
    config, *data = read(path)
    group, n = config["group"], config["size"]
    if path.stem.startswith("after-"): group = "revised"
    assert not any(row["kind"] == "failed" for row in data), path
    for row in data:
        if row["kind"] != "trial" or not row["trial"]:
            continue
        key = (group,n,row["workload"],row["vu"])
        sets.setdefault(key,[]).append(row)
        for w in row["workers"]:
            workers.append(dict(group=group,n=n,workload=key[2],vu=key[3],trial=row["trial"],**w))
        state=row["state"]
        assert not any(state[k] for k in ("discrepancies","extraPurchases","extraCancellations"))
        assert row["extra"] == 0

results=[]
for (group,n,workload,vu), trials in sets.items():
    def med(f):
        return round(st.median(f(t) for t in trials),3)
    def agg(field):
        return med(lambda t: sum(w[field] for w in t["workers"]))
    stops=sorted(set(s for t in trials for s in t["stop"]))
    success=sum(t["successful"] for t in trials)
    total=sum(t["requests"] for t in trials)
    errors=sum(t["unexpected"] for t in trials)
    expected=sum(t["rejections"] for t in trials)
    results.append(dict(group=group,replicas=n,workload=workload,vu=vu,runs=len(trials),
        gate="+".join(stops) or ("pass" if len(trials)==3 else "incomplete"),
        rps=med(lambda t:t["rps"]),low=min(t["rps"] for t in trials),high=max(t["rps"] for t in trials),
        purchasesPerSec=med(lambda t:t["bookingRate"]),
        **{q:med(lambda t:t["latency"][q]) for q in ("avg","p50","p95","p99")},
        requests=total,errors=errors,errorPct=round(100*errors/total,3),expected=expected,
        expectedPct=round(100*expected/total,3),fairness=med(lambda t:t["fairness"]),
        cores=agg("cores"),memoryMiB=round(agg("bytes")/1048576,1),
        cpuMsPerSuccess=round(sum(w["cpuMs"] for t in trials for w in t["workers"])/success,3) if success else "",
        busyPeak=max(t["pg"]["peak"] for t in trials),queueSum=agg("queued"),
        checkoutP95=med(lambda t:t["acquire"].get("p95",0)),txP95=med(lambda t:t["tx"].get("p95",0)),
        lockQueryP95=med(lambda t:t["lockSql"].get("p95",0)),
        waits=sum(t["pg"]["waitMs"]["n"] for t in trials),
        longestSampleMs=max((t["pg"]["waitMs"].get("max",0) for t in trials),default=0),
        receipts=sum(t["unique"] for t in trials),cancellations=sum(t["cancelled"] for t in trials)))
for r in results:
    base=next((x for x in results if x["group"]==("fixed" if r["group"]=="policy" else r["group"])
        and x["replicas"]==1 and x["workload"]==r["workload"] and x["vu"]==r["vu"] and x["gate"]=="pass"),None)
    ratio=r["rps"]/base["rps"] if base and r["gate"]=="pass" else None
    r["gainPct"]=round(100*(ratio-1),2) if ratio else ""
    r["efficiencyPct"]=round(100*ratio/r["replicas"],2) if ratio else ""
table("comparison.csv",results)
table("workers.csv",workers)
plt.rcParams.update({"font.size":9,"axes.spines.top":False,"axes.spines.right":False,
    "axes.titlelocation":"left","axes.titleweight":"bold","svg.fonttype":"none","svg.hashsalt":"scale8"})
colors=["#b73422","#18634f","#315a78","#aa6b18"]
def save(fig,filename):
    fig.tight_layout(pad=2)
    fig.savefig(root / (filename+".svg"),metadata={"Date":None},bbox_inches="tight")
    svg=root / (filename+".svg")
    lines=svg.read_text(encoding="utf8").splitlines()
    svg.write_text("\n".join(line.rstrip() for line in lines)+"\n",encoding="utf8")
    plt.close(fig)
def series(group,n,workload="balanced"):
    return [r for r in results if r["group"]==group and r["replicas"]==n and r["workload"]==workload]
fig,axes=plt.subplots(3,3,figsize=(13,9))
fig.suptitle("Balanced traffic at 10 clients  /  median of three short trials",fontsize=15,fontweight="bold")
fields=["rps","p95","p99","cores","memoryMiB","checkoutP95","cpuMsPerSuccess","efficiencyPct","busyPeak"]
titles=["Requests per second","p95 latency (ms)","p99 latency (ms)","API CPU (cores)","API memory (MiB)","Pool checkout p95 (ms)",
        "API CPU ms per success","Replica efficiency (%)","Peak sampled active sessions"]
for ax,field,title in zip(axes.flat,fields,titles):
    for i,(g,label) in enumerate([("fixed","Fixed / round robin"),("growing","Growing / round robin"),("policy","Fixed / least connections")]):
        points=[r for n in (1,2,4,8) for r in series(g,n) if r["vu"]==10 and r["gate"]=="pass"]
        ax.plot([r["replicas"] for r in points],[r[field] for r in points],marker="os^"[i],color=colors[i],label=label)
    ax.set(xticks=[1,2,4,8],xlabel="API replicas",ylim=(0,None))
    ax.set_title(title)
    ax.grid(axis="y",alpha=.23)
axes[0,0].legend(fontsize=7)
save(fig,"scaling")
fig,axes=plt.subplots(2,2,figsize=(11,6))
for j,group in enumerate(["fixed","growing"]):
    for i,n in enumerate([1,2,4,8]):
        points=series(group,n)
        for ax,k,title in [(axes[0,j],"errorPct","Unexpected errors (%)"),(axes[1,j],"p95","p95 latency (ms)")]:
            ax.plot([str(r["vu"]) for r in points],[r[k] for r in points],marker="o",color=colors[i],label=str(n)+" API")
            ax.set_title(group.capitalize()+" budget / "+title)
            ax.set_xlabel("Virtual users")
            ax.grid(axis="y",alpha=.2)
    axes[0,j].legend(fontsize=8)
    axes[0,j].axhline(1,ls=":",color="#555555")
    axes[1,j].axhline(350,ls=":",color="#555555")
fig.suptitle("Balanced traffic  /  final points include stopped trials",fontweight="bold")
save(fig,"limits")
failure=read(raw/"recovery.jsonl")
fig,axes=plt.subplots(1,2,figsize=(11,4))
signals=[r for r in failure if r["kind"] in ("worker","outage","pressure")]
labels=[r.get("signal",r.get("label","Redis bridge")) for r in signals]
startup=[r.get("restartMs",r.get("startMs",0)) for r in signals]
axes[0].barh(labels,startup,label="Start command",color=colors[2])
axes[0].barh(labels,[r["recovery"]["ms"] for r in signals],left=startup,label="First verified response",color=colors[1])
axes[0].set_title("Service recovery after release or restart (ms)")
axes[0].legend(fontsize=7)
auth=[r for r in failure if r["kind"]=="auth"]
labels=["login","limited","account","global"]
for offset,field,title,color in [(-.17,"latency","HTTP",colors[2]),(.17,"redis","One Redis call",colors[0])]:
    ys=[st.median(r[field]["p95"] for r in auth if r["label"]==label) for label in labels]
    axes[1].bar([i+offset for i in range(4)],ys,.34,label=title,color=color)
axes[1].set_xticks(range(4),labels)
axes[1].set_title("Authentication p95 (ms)")
axes[1].legend(fontsize=7)
save(fig,"reliability")
overhead=read(raw/"overhead.jsonl")
fig,axes=plt.subplots(1,2,figsize=(10,3.5))
for ax,q in zip(axes,["p50","p95"]):
    for i,key in enumerate(["memory","shared"]):
        ax.bar([x["trial"]+(i-.5)*.36 for x in overhead],[x[key][q] for x in overhead],
               width=.36,label=key,color=colors[i])
    ax.set_xticks([1,2,3])
    ax.set_xlabel("Trial")
    ax.set_title("Rejected request "+q+" (ms)")
    ax.legend()
save(fig,"counter")
fig,axes=plt.subplots(1,2,figsize=(11,4))
for ax,key,title in zip(axes,["rps","p95"],["Requests/s","p95 latency (ms)"]):
    for i,group in enumerate(["fixed","growing","validation"]):
        for n in [1,2,4,8]:
            rows=[r for r in series(group,n,"sustained") if r["runs"]==3 and r["gate"]=="pass"]
            for r in rows:
                ax.scatter(r["vu"],r[key],marker="os^v"[[1,2,4,8].index(n)],s=48,color=colors[i],
                           label=group+" / "+str(n)+" workers" if r==rows[0] else None)
    ax.set_title(title)
    ax.set_xlabel("Virtual users")
    ax.set_ylim(bottom=0)
    ax.grid(axis="y",alpha=.2)
axes[1].legend(fontsize=7,loc="upper left",bbox_to_anchor=(1,1))
fig.suptitle("Sustained traffic / only complete passing sets",fontweight="bold")
save(fig,"sustained")
recheck=[r for r in results if r["group"]=="revised"]
if recheck:
    fig,axes=plt.subplots(1,3,figsize=(11,3.5))
    for ax,k,name in zip(axes,["p95","errorPct","purchasesPerSec"],["p95 latency (ms)","Unexpected errors (%)","Unique purchases/s"]):
        for i,g in enumerate(["validation","revised"]):
            vals=series(g,4,"sustained")
            ax.bar([j+(i-.5)*.35 for j in range(len(vals))],[v[k] for v in vals],.35,
                   color=colors[i],label=["Original","Revised"][i])
        ax.set_xticks([0,1],["50 VUs","100 VUs"])
        ax.set_title(name)
    axes[0].legend(fontsize=7)
    fig.suptitle("Four replicas / includes failed and stopped trials",fontweight="bold")
    save(fig,"backpressure")
print(len(results),"cells",sum(r["runs"] for r in results),"trials",sum(r["requests"] for r in results),"requests")
print("Passed sustained",[(r["group"],r["replicas"],r["vu"],r["rps"]) for r in results if r["workload"]=="sustained" and r["gate"]=="pass"])
