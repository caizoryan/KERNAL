// circle's Display: a fixed-size preview of its look (see ../preview/helpers.js).
import { Preview } from "../preview/helpers.js";

export const CirclePreviewDisplay = Preview({ tag: "circle", filled: true, fixed: { cx: 24, cy: 24, r: 18 } });
