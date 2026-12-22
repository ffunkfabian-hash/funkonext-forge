import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import { translateProps } from "./jsx.js";

export { Fragment };
export const jsx: typeof reactJsx = (type, props, key) => reactJsx(type, translateProps(type, props), key);
export const jsxs: typeof reactJsxs = (type, props, key) => reactJsxs(type, translateProps(type, props), key);
