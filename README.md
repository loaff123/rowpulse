# RowPulse

[Open RowPulse](https://loaff123.github.io/rowpulse/) · [简体中文](#简体中文)

In the three-light example, extending the exposure from 3.1 to 4 ms raises the worst row difference from **1.61% to 6.86%** of full power. The shortest setting within a 3.5% limit is 3 ms.

RowPulse compares rolling shutter exposures under pulsed lighting. Give it a range for the time between rows, plus each light's pulse period, on time and relative power. It checks every possible constant line time in that range and every combination of initial phases under the [model](REPORT.md). A test chart and row data show how to reproduce each worst case.

## Try it

With Node 24, run the offline examples from the source directory.

```sh
node cli.mjs demo
```

The summary lines are `rig best 3100 us, shortest pass 3000` and `sensor best 10000 us, shortest pass 10000`. To use the browser offline, run `python3 -m http.server 3000 --bind 127.0.0.1` here and open http://127.0.0.1:3000/. The modules and example files need HTTP.

1. Compare 500 and 3100 µs. The two panels use their **own** worst timing. The cyan probe starts on row 38, the dark row for 500 µs.
2. Advance the start offset, then reset. Select 3000 µs to check what a slightly shorter exposure costs in uniformity. Arrow keys adjust the sliders.
3. Open **Edit setup** to change the lights, import a setup or set the limit in basis points. Export the setup and report for verification. Rows CSV uses the selected setting at zero offset. Reloading restores the example. No uploads or storage.

## Input and output

Copy this [setup](examples/rig.json) or use the [35 µs timing example](examples/sensor.json).

```json
{"height":240,"line":[12800,13200],"lights":[[1000,310,5],[1550,700,4],[625,210,2]],"exposures":[500,800,1000,1250,1550,2000,2500,3000,3100,3125,3500,4000],"limit":350}
```

| Field | Integer values |
|---|---|
| height | 2–4096 active rows |
| line | Minimum and maximum ns between row starts, 1–100000 inclusive |
| lights | 1–6 triples of period in µs (100–100000), on time in µs (0 to period), weight at full power (1–1000) |
| exposures | 1–48 distinct candidates in µs, 1–100000 |
| limit | 0–10000 basis points of full scale. 100 bp = 1% |

Use a UTF-8 JSON file up to 1 MiB, with these five plain keys exactly once, decimal integers and no BOM, exponents, decimals or negative zero. Array order matters. The report normalizes object key order.

```sh
node cli.mjs plan examples/rig.json > ../plan.json
node cli.mjs verify examples/rig.json ../plan.json
node cli.mjs csv examples/rig.json 500 > ../rows.csv
```

`best` minimizes spread, with ties going to the shorter exposure. `fast` is the shortest passing setting or null. Without an exposure argument the CLI exports the best setting. Divide CSV start and signal numerators by denominator to obtain ns and weighted ns. For relative intensity, divide signal numerator by full scale numerator. Verification recomputes and compares exact report bytes including the final LF. The separate Python audit checks the mathematics.

## Limits and checks

Full scale assumes all sources continuously on. Spread is the difference between brightest and darkest row under spatially uniform illumination divided by that scale. A dark image can pass. Only rectangular pulses, fixed periods, linear response and independent phases are covered. Verify actual exposure steps, blur, saturation, flicker and timing on your equipment. Neither example is a camera test.

```sh
node --test test.mjs
python3 -I -B reference.py
node benchmark.mjs > ../benchmark.json
python3 -I -B release.py ../source.zip
python3 -I -B release.py --site ../site.zip
```

See the [technical report](REPORT.md) for the proof, comparisons, browser checks and reproducibility notes. [MIT](LICENSE). No third-party runtime packages.

## 简体中文

三灯示例中，把曝光从 3.1 毫秒延长至 4 毫秒，最坏行差从全亮信号的 **1.61% 升到 6.86%**。上限为 3.5% 时，最短达标曝光为 3 毫秒。RowPulse 在候选设置中比较卷帘快门条纹风险，并给出可复现最坏情况的行间隔与各灯相位。

在源码目录用 Node 24 运行 `node cli.mjs demo`。网页离线使用可运行 `python3 -m http.server 3000 --bind 127.0.0.1`，打开 http://127.0.0.1:3000/，选择「简体中文」。左右测试卡分别从各自最坏时序开始。滑动偏移观察条纹移动，用青线查看逐行信号，重置后选择 3000 µs 与最低行差方案比较。刷新会恢复示例。

「编辑参数」可导入[参数文件](examples/rig.json)。输入 2–4096 行、1–100000 纳秒的行间隔上下界、1–6 盏灯和 1–48 个不同曝光时长（1–100000 微秒）。每盏灯依次输入周期（100–100000 微秒）、亮灯时长（0 至周期，微秒）、全亮权重（1–1000）。上限为 0–10000 基点，100 基点等于 1%。全部输入为整数。参数文件限 1 MiB，使用 UTF-8，无 BOM。浏览器内计算，不上传或持久保存参数。

报告中的 best 是最低行差曝光，并列取较短者。fast 是最短达标曝光，若无则为 null。网页 CSV 对应所选曝光的零偏移，命令行省略曝光时导出最佳设置。参数、报告、逐行 CSV 的生成与复核命令见上文。请保留报告原始字节及末尾换行。独立验证运行 `python3 -I -B reference.py`。

行差按所有灯持续全亮归一化。全暗场景也可能达标。模型要求每帧行间隔恒定、各灯为独立初相的固定周期矩形脉冲、成像响应线性。35 微秒示例仅行间隔来自公开资料。两个示例都是模拟，实际亮度、模糊、饱和和时序需实拍确认。[技术报告](REPORT.md) · [MIT 许可](LICENSE)
