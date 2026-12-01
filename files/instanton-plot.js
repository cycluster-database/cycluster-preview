function instantonValue(value) {
    const match = String(value).match(/^(-?\d+)(?:\/(\d+))?$/);
    if (!match) return null;
    let n = BigInt(match[1]), d = BigInt(match[2] || 1);
    if (!d) return null;
    if (n < 0n) n = -n;
    let a = n, b = d;
    while (b) [a, b] = [b, a % b];
    n /= a; d /= a;
    const number = Number(n) / Number(d);
    return Number.isFinite(number) ? {number, key: `${n}/${d}`, text: `${n}${d === 1n ? "" : `/${d}`}`} : null;
}

function instantonPairs(rows) {
    const pairs = new Map(), missing = [];
    for (const row of rows) {
        const x = instantonValue(row.inst_list?.[0]), y = instantonValue(row.inst_list?.[2]);
        if (!x || !y) { missing.push(row.nn); continue; }
        const key = `${x.key},${y.key}`;
        if (!pairs.has(key)) pairs.set(key, {x: x.number, y: y.number, values: [x.text, y.text], rows: []});
        pairs.get(key).rows.push(row);
    }
    return {points: [...pairs.values()], missing};
}

async function instantonRecords() {
    if (preview) {
        const response = await fetch("data/operators/theta_degree4_operators.json");
        if (!response.ok) throw new Error("Cannot load the fourth-order catalogue");
        return response.json();
    }
    const rows = [];
    let page;
    do {
        const response = await fetch(`${apiurl}/operators?select=nn,inst_list&degtheta=eq.4&order=nn&limit=1000&offset=${rows.length}`);
        if (!response.ok) throw new Error("Cannot load instanton data from the database");
        page = await response.json();
        rows.push(...page);
    } while (page.length);
    return rows;
}

function instantonTicks(scale, pixels, spacing) {
    const [low, high] = scale.domain();
    const first = Math.max(-2, Math.floor(Math.log10(Math.max(low, .01))));
    const last = Math.ceil(Math.log10(high));
    const step = Math.max(1, Math.ceil((last - first) / Math.max(2, pixels / spacing)));
    let values = low <= 0 ? [0] : [];
    values.push(...d3.range(first, last + 1).filter(e => e % step === 0).map(e => 10 ** e).filter(v => v >= low && v <= high));
    if (values.length < 2) values = scale.ticks(Math.max(2, Math.floor(pixels / spacing)));
    return values.filter((v, i) => !i || Math.abs(scale(v) - scale(values[i - 1])) > 26);
}

function instantonTickLabels(axis) {
    axis.selectAll(".tick text").each(function(value) {
        const text = d3.select(this);
        if (!value || value === 1) { text.text(value); return; }
        const exponent = Math.log10(Math.abs(value));
        const power = Math.abs(exponent - Math.round(exponent)) < 1e-8;
        const parts = d3.format(".5~g")(value).split("e");
        if (!power && parts.length === 1) { text.text(parts[0]); return; }
        text.text(power ? "10" : `${parts[0]}\u00d710`);
        text.append("tspan").attr("baseline-shift", "super").attr("font-size", ".75em")
            .text(power ? Math.round(exponent) : Number(parts[1]));
    });
}

async function loadInstantonPlot() {
    const host = document.getElementById("instanton-plot"), status = document.getElementById("instanton-count");
    try {
        const rows = await instantonRecords(), {points, missing} = instantonPairs(rows);
        if (!points.length) throw new Error("No instanton pairs are available");
        const count = rows.length - missing.length;
        status.textContent = `${count}${missing.length ? ` of ${rows.length}` : ""} operators \u00b7 ${points.length} distinct pairs`;
        const svg = d3.select("#instanton-svg"), popup = document.getElementById("instanton-popup");
        const clip = svg.append("defs").append("clipPath").attr("id", "instanton-clip").append("rect");
        const xGrid = svg.append("g").attr("class", "instanton-grid");
        const yGrid = svg.append("g").attr("class", "instanton-grid");
        const xAxis = svg.append("g").attr("class", "instanton-axis");
        const yAxis = svg.append("g").attr("class", "instanton-axis");
        const xLabel = svg.append("text").attr("class", "instanton-axis-label").attr("text-anchor", "middle");
        const yLabel = svg.append("text").attr("class", "instanton-axis-label").attr("text-anchor", "middle");
        for (const [label, index] of [[xLabel, "1"], [yLabel, "3"]]) {
            label.append("tspan").text("|"); label.append("tspan").attr("font-style", "italic").text("n");
            label.append("tspan").attr("baseline-shift", "sub").attr("font-size", ".75em").text(index);
            label.append("tspan").text("|");
        }
        const marks = svg.append("g").attr("clip-path", "url(#instanton-clip)").selectAll("a").data(points).join("a")
            .attr("class", p => `instanton-point${p.rows.length > 1 ? " shared" : ""}`)
            .attr("href", p => operatorLink(p.rows[0].nn))
            .attr("data-operators", p => p.rows.map(r => r.nn).join(" "))
            .attr("aria-label", p => `${p.rows.map(r => r.nn).join(", ")}. Absolute instanton numbers ${p.values.join(", ")}`);
        marks.append("circle").attr("r", p => p.rows.length > 1 ? 4.6 : 3.8);
        let x, y, bounds, pinned = false, hideTimer;
        function hide() { clearTimeout(hideTimer); popup.hidden = true; pinned = false; }
        function show(event, point, pin = false) {
            clearTimeout(hideTimer);
            pinned = pin;
            popup.replaceChildren();
            const values = document.createElement("dl");
            point.values.forEach((value, i) => {
                const label = document.createElement("dt"), number = document.createElement("dd");
                label.innerHTML = `|n<sub>${i ? 3 : 1}</sub>|`;
                number.textContent = value;
                values.append(label, number);
            });
            const links = document.createElement("nav");
            links.setAttribute("aria-label", "Operators at this point");
            point.rows.forEach(row => {
                const link = document.createElement("a");
                link.href = operatorLink(row.nn); link.textContent = row.nn; links.append(link);
            });
            popup.append(values, links);
            popup.hidden = false;
            const parent = host.getBoundingClientRect(), anchor = event.currentTarget.getBoundingClientRect();
            popup.style.left = `${Math.max(8, Math.min(anchor.left - parent.left + 12, parent.width - popup.offsetWidth - 8))}px`;
            popup.style.top = `${Math.max(8, Math.min(anchor.top - parent.top + 12, parent.height - popup.offsetHeight - 8))}px`;
            if (pin) links.querySelector("a").focus({preventScroll: true});
        }
        marks.on("pointerenter focus", function(event, point) { if (!pinned) show(event, point); })
            .on("pointerleave blur", () => { if (!pinned) hideTimer = setTimeout(hide, 160); })
            .on("click", function(event, point) {
                if (point.rows.length > 1 && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault(); event.stopPropagation(); show(event, point, true);
                }
            });
        popup.addEventListener("pointerenter", () => clearTimeout(hideTimer));
        popup.addEventListener("pointerleave", () => { if (!pinned) hide(); });
        document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
        document.addEventListener("pointerdown", event => { if (!host.contains(event.target)) hide(); });

        function update(transform) {
            hide();
            const sx = transform.rescaleX(x), sy = transform.rescaleY(y);
            const tx = instantonTicks(sx, bounds.right - bounds.left, 76);
            const ty = instantonTicks(sy, bounds.bottom - bounds.top, 38);
            xAxis.attr("transform", `translate(0,${bounds.bottom})`).call(d3.axisBottom(sx).tickValues(tx).tickSizeOuter(0)).call(instantonTickLabels);
            yAxis.attr("transform", `translate(${bounds.left},0)`).call(d3.axisLeft(sy).tickValues(ty).tickSizeOuter(0)).call(instantonTickLabels);
            xGrid.attr("transform", `translate(0,${bounds.bottom})`).call(d3.axisBottom(sx).tickValues(tx).tickSize(bounds.top - bounds.bottom).tickFormat(""));
            yGrid.attr("transform", `translate(${bounds.left},0)`).call(d3.axisLeft(sy).tickValues(ty).tickSize(bounds.left - bounds.right).tickFormat(""));
            marks.select("circle").attr("cx", p => sx(p.x)).attr("cy", p => sy(p.y));
        }
        const zoom = d3.zoom().scaleExtent([1, 4096]).clickDistance(4).on("zoom", event => update(event.transform));
        svg.call(zoom);
        function draw() {
            const width = host.clientWidth, height = host.clientHeight;
            bounds = {left: 95, right: width - 18, top: 16, bottom: height - 60};
            x = d3.scaleSymlog().domain([0, d3.max(points, p => p.x) * 1.5 || 1]).range([bounds.left, bounds.right]);
            y = d3.scaleSymlog().domain([0, d3.max(points, p => p.y) * 2 || 1]).range([bounds.bottom, bounds.top]);
            svg.attr("viewBox", `0 0 ${width} ${height}`);
            clip.attr("x", bounds.left - 6).attr("y", bounds.top - 6).attr("width", bounds.right - bounds.left + 12).attr("height", bounds.bottom - bounds.top + 12);
            xLabel.attr("x", (bounds.left + bounds.right) / 2).attr("y", height - 16);
            yLabel.attr("transform", `translate(18,${(bounds.top + bounds.bottom) / 2}) rotate(-90)`);
            zoom.extent([[bounds.left, bounds.top], [bounds.right, bounds.bottom]])
                .translateExtent([[bounds.left, bounds.top], [bounds.right, bounds.bottom]]);
            svg.call(zoom.transform, d3.zoomIdentity);
        }
        new ResizeObserver(draw).observe(host);
        draw();
        document.getElementById("instanton-zoom-in").onclick = () => svg.call(zoom.scaleBy, 2);
        document.getElementById("instanton-zoom-out").onclick = () => svg.call(zoom.scaleBy, .5);
        document.getElementById("instanton-reset").onclick = () => svg.call(zoom.transform, d3.zoomIdentity);
        document.querySelectorAll(".instanton-tools button").forEach(button => button.disabled = false);
        const download = document.getElementById("instanton-download");
        const csv = "nn,n1,n3\n" + points.flatMap(point => point.rows).map(row => [row.nn, row.inst_list[0], row.inst_list[2]].join(",")).join("\n") + "\n";
        download.href = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
        download.hidden = false;
    } catch (error) {
        status.textContent = "Instanton data could not be loaded.";
        console.error(error);
    }
}

if (document.getElementById("instanton-plot")) loadInstantonPlot();
