// Правила совместимости товаров с объектами на фото комнаты + безопасные области наложения.
export const sceneLabels = {
  window: "Окно",
  bed: "Кровать",
  sofa: "Диван",
  armchair: "Кресло"
};

export const hasFurniture = (scene) => Boolean(scene?.bed || scene?.sofa || scene?.armchair);

export function fits(cat, scene) {
  if (!scene) return true;
  if (cat === "kit") return Boolean(scene.window && hasFurniture(scene));
  if (cat === "curtains" || cat === "tulle") return Boolean(scene.window);
  return true;
}

export function missingText(cat, scene) {
  if (cat === "kit") {
    if (!scene?.window && !hasFurniture(scene)) {
      return "Нужны окно и кровать или диван на фото";
    }
    if (!scene?.window) {
      return "Нужно окно на фото";
    }
    return "На фото только окно без кровати или дивана — наволочки на подушки из комплекта примерить некуда";
  }
  if (cat === "curtains" || cat === "tulle") {
    return "Нужно окно на фото";
  }
  return "Нужно окно, кровать или диван на фото";
}

export function editRegions(cat, boxes, opts = {}) {
  if (!boxes) return [[-0.08, -0.08, 1.08, 1.08]];
  const regions = [];
  if (boxes.window && (cat === "curtains" || cat === "tulle" || cat === "kit")) {
    const [l, t, r, b] = boxes.window;
    const w = r - l;
    const h = b - t;
    if (cat === "tulle" && opts.isKitchen) {
      regions.push([l - w * 0.25, Math.max(-0.05, t - h * 0.25), r + w * 0.25, Math.min(1.05, b + h * 0.24)]);
    } else {
      const marginX = cat === "tulle" ? 0.3 : 0.36;
      regions.push([l - w * marginX, -0.05, r + w * marginX, 1.05]);
    }
  }
  if (cat === "kit") {
    const furn = boxes.bed || boxes.sofa || boxes.armchair;
    if (furn) {
      const [fl, ft, fr, fb] = furn;
      const fw = fr - fl;
      const fh = fb - ft;
      regions.push([fl - fw * 0.12, ft - fh * 0.24, fr + fw * 0.12, fb + fh * 0.10]);
    }
  }
  return regions.length ? regions : [[-0.08, -0.08, 1.08, 1.08]];
}
