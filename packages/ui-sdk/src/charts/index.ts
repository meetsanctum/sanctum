// @meetsanctum/ui-sdk/charts: Sanctum's charts, whole, for the shell and
// apps' pages alike. Each is drawn in SVG on whole pixels, takes plain
// times and values, and brings its own readout, which a tap pins, and list
// for screen readers. Their days, hours and times are the home clock's
// (useHomeClock), so a device away from home charts the home's day. The kit
// serves them as a module of their own, so a page that charts nothing loads
// none of them.

export {
  DayBandChart,
  DayBandMarks,
  type BandLevel,
  type BandSpan,
  type DayBandChartProps,
  type DayBandMarksProps,
} from "./band";
export { DayTimeAxis, type DayTimeAxisProps } from "./axis";
export {
  DayStripChart,
  type DayStripChartProps,
  type StripMark,
  type StripSpan,
} from "./strip";
export {
  LineChart,
  type ChartFormat,
  type DayLineChartProps,
  type LineChartProps,
  type LinePoint,
  type LineSpan,
} from "./line";
export type { DaysLineChartProps, LineSeries } from "./days-line";
export { evenScaleOf, type ChartScale } from "./scale";
export {
  WeekColumnsChart,
  type WeekColumn,
  type WeekColumnsChartProps,
} from "./week-columns";
export {
  WeekRangeChart,
  type WeekRange,
  type WeekRangeChartProps,
  type WeekRangeFormat,
} from "./week-ranges";
export {
  ComparisonChart,
  type ComparisonLine,
  type ComparisonPanel,
  type ComparisonChartProps,
} from "./comparison";
