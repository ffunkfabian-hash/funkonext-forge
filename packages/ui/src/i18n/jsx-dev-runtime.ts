import { Fragment, jsxDEV as reactJsxDev } from "react/jsx-dev-runtime";
import { translateProps } from "./jsx.js";

export { Fragment };
export const jsxDEV: typeof reactJsxDev = (type, props, ...rest) => reactJsxDev(type, translateProps(type, props), ...rest);
