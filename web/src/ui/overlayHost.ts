// 原生抽屉在浏览器顶层，里面的弹窗和下拉也必须挂在抽屉中。
import { createContext, useContext } from "react";

export const OverlayHost = createContext<HTMLElement | null>(null);
export const useOverlayHost = () => useContext(OverlayHost) ?? document.body;
