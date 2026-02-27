const pageConstants = {
  widthMm: 210,
  heightMm: 297,
  paddingMm: 10,
  gapMm: 6,
  cardWidthMm: 88,
  cardHeightMm: 110,
  imageWidthMm: 79,
  imageHeightMm: 86.9
};

const state = {
  items: [],
  renderedItems: [],
  layout: null,
  selectedId: null,
  locked: false
};

const imageInput = document.getElementById("imageInput");
const naturalRotationToggle = document.getElementById("naturalRotationToggle");
const confirmBtn = document.getElementById("confirmBtn");
const resetBtn = document.getElementById("resetBtn");
const statusText = document.getElementById("statusText");
const pagesContainer = document.getElementById("a4Pages");
const template = document.getElementById("polaroidTemplate");

const editorPanel = document.getElementById("editorPanel");
const captionText = document.getElementById("captionText");
const zoomRange = document.getElementById("zoomRange");
const rotateRange = document.getElementById("rotateRange");
const offsetXRange = document.getElementById("offsetXRange");
const offsetYRange = document.getElementById("offsetYRange");

imageInput.addEventListener("change", handleFilesChanged);
naturalRotationToggle.addEventListener("change", handleNaturalRotationToggle);
confirmBtn.addEventListener("click", handleConfirm);
resetBtn.addEventListener("click", handleReset);

captionText.addEventListener("input", () => applySelectedEdit("caption", captionText.value));
zoomRange.addEventListener("input", () => applySelectedEdit("zoom", Number(zoomRange.value)));
rotateRange.addEventListener("input", () => applySelectedEdit("imageRotationDegrees", Number(rotateRange.value)));
offsetXRange.addEventListener("input", () => applySelectedEdit("offsetX", Number(offsetXRange.value)));
offsetYRange.addEventListener("input", () => applySelectedEdit("offsetY", Number(offsetYRange.value)));

async function handleFilesChanged() {
  if (!imageInput.files || imageInput.files.length === 0) {
    return;
  }

  const files = Array.from(imageInput.files);
  const items = [];

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const imageUrl = URL.createObjectURL(file);
    const dimensions = await probeImageDimensions(imageUrl);
    items.push({
      id: crypto.randomUUID(),
      fileIndex: i,
      file,
      imageUrl,
      imageWidth: dimensions.width,
      imageHeight: dimensions.height,
      caption: "",
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      imageRotationDegrees: 0,
      cardRotationDegrees: getRandomRotation()
    });
  }

  cleanupObjectUrls();
  state.items = items;
  state.locked = false;
  state.selectedId = items.length > 0 ? items[0].id : null;
  renderPreview();
}

function handleNaturalRotationToggle() {
  if (state.locked) {
    naturalRotationToggle.checked = Boolean(state.layout?.useNaturalRotation);
    return;
  }

  renderPreview();
}

function renderPreview() {
  pagesContainer.innerHTML = "";
  state.renderedItems = [];

  if (state.items.length === 0) {
    editorPanel.classList.add("disabled");
    confirmBtn.disabled = true;
    resetBtn.disabled = true;
    statusText.textContent = "Upload images to begin.";
    return;
  }

  const layout = calculateLayout(state.items.length);
  layout.useNaturalRotation = naturalRotationToggle.checked;
  state.layout = layout;
  state.renderedItems = [...state.items];

  const itemsPerPage = layout.maxItems;
  const totalPages = Math.ceil(state.renderedItems.length / itemsPerPage);

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    const a4Page = document.createElement("div");
    a4Page.className = "a4-page";

    const grid = document.createElement("div");
    grid.className = "a4-grid";
    grid.style.padding = `${layout.paddingMm}mm`;
    grid.style.gap = `${layout.gapMm}mm`;
    grid.style.gridTemplateColumns = `repeat(${layout.columns}, ${layout.cardWidthMm}mm)`;
    grid.style.gridAutoRows = `${layout.cardHeightMm}mm`;
    grid.style.justifyContent = "center";
    grid.style.alignContent = "start";

    const start = pageIndex * itemsPerPage;
    const endExclusive = Math.min(start + itemsPerPage, state.renderedItems.length);

    for (let i = start; i < endExclusive; i += 1) {
      const item = state.renderedItems[i];
    const node = template.content.firstElementChild.cloneNode(true);
    const image = node.querySelector(".polaroid-image");
    const captionPreview = node.querySelector(".caption-preview");
    const cropBox = node.querySelector(".image-crop-box");

    node.dataset.id = item.id;
    node.classList.toggle("selected", item.id === state.selectedId);
    node.style.transform = `rotate(${naturalRotationToggle.checked ? item.cardRotationDegrees : 0}deg)`;
    node.style.width = `${layout.cardWidthMm}mm`;
    node.style.height = `${layout.cardHeightMm}mm`;
    node.style.padding = `${layout.framePaddingMm}mm ${layout.framePaddingMm}mm ${layout.captionSpaceMm}mm`;
    cropBox.style.height = `${layout.imageHeightMm}mm`;

    image.src = item.imageUrl;
    image.style.width = `${item.imageWidth}px`;
    image.style.height = `${item.imageHeight}px`;

    captionPreview.textContent = item.caption;

    node.addEventListener("click", () => selectItem(item.id));
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectItem(item.id);
      }
    });

    queueMicrotask(() => {
      applyImageTransform(image, cropBox, item);
    });

    grid.appendChild(node);
    }

    a4Page.appendChild(grid);
    pagesContainer.appendChild(a4Page);
  }

  if (state.selectedId && !state.renderedItems.some((x) => x.id === state.selectedId)) {
    state.selectedId = state.renderedItems.length > 0 ? state.renderedItems[0].id : null;
  }

  syncEditorPanel();

  statusText.textContent = `${state.renderedItems.length} image(s) across ${totalPages} A4 page(s). Edit and press Confirm to lock and download.`;

  confirmBtn.disabled = state.renderedItems.length === 0 || state.locked;
  resetBtn.disabled = state.items.length === 0;
  naturalRotationToggle.disabled = state.locked;
}

function applyImageTransform(imageElement, cropBoxElement, item) {
  const boxWidth = cropBoxElement.clientWidth;
  const boxHeight = cropBoxElement.clientHeight;

  if (boxWidth === 0 || boxHeight === 0) {
    return;
  }

  const fitScale = Math.max(boxWidth / item.imageWidth, boxHeight / item.imageHeight);
  const scale = fitScale * item.zoom;
  const drawWidth = item.imageWidth * scale;
  const drawHeight = item.imageHeight * scale;

  const maxOffsetX = Math.max((drawWidth - boxWidth) / 2, 0);
  const maxOffsetY = Math.max((drawHeight - boxHeight) / 2, 0);
  const translateX = item.offsetX * maxOffsetX;
  const translateY = item.offsetY * maxOffsetY;

  imageElement.style.transform =
    `translate(-50%, -50%) translate(${translateX}px, ${translateY}px) ` +
    `scale(${scale}) rotate(${item.imageRotationDegrees}deg)`;
}

function syncEditorPanel() {
  const selected = state.renderedItems.find((item) => item.id === state.selectedId);
  if (!selected || state.locked) {
    editorPanel.classList.add("disabled");
    return;
  }

  editorPanel.classList.remove("disabled");
  captionText.value = selected.caption;
  zoomRange.value = selected.zoom.toString();
  rotateRange.value = selected.imageRotationDegrees.toString();
  offsetXRange.value = selected.offsetX.toString();
  offsetYRange.value = selected.offsetY.toString();
}

function selectItem(id) {
  if (state.locked) {
    return;
  }

  state.selectedId = id;
  renderPreview();
}

function applySelectedEdit(field, value) {
  if (state.locked) {
    return;
  }

  const selected = state.items.find((item) => item.id === state.selectedId);
  if (!selected) {
    return;
  }

  selected[field] = value;

  const card = pagesContainer.querySelector(`.polaroid[data-id="${selected.id}"]`);
  if (!card) {
    return;
  }

  const image = card.querySelector(".polaroid-image");
  const cropBox = card.querySelector(".image-crop-box");
  const captionPreview = card.querySelector(".caption-preview");

  if (field === "caption") {
    captionPreview.textContent = value;
  }

  applyImageTransform(image, cropBox, selected);
}

async function handleConfirm() {
  if (!state.layout || state.renderedItems.length === 0 || state.locked) {
    return;
  }

  state.locked = true;
  confirmBtn.disabled = true;
  naturalRotationToggle.disabled = true;
  imageInput.disabled = true;
  editorPanel.classList.add("disabled");
  statusText.textContent = "Layout locked. Generating PDF...";

  try {
    const formData = new FormData();
    state.items.forEach((item) => formData.append("files", item.file, item.file.name));
    formData.append(
      "settingsJson",
      JSON.stringify({
        layout: state.layout,
        items: state.items.map((item, index) => ({
          fileIndex: index,
          caption: item.caption,
          zoom: item.zoom,
          offsetX: item.offsetX,
          offsetY: item.offsetY,
          imageRotationDegrees: item.imageRotationDegrees,
          cardRotationDegrees: item.cardRotationDegrees
        }))
      })
    );

    const response = await fetch("/Polaroid/GeneratePdf", {
      method: "POST",
      body: formData
    });

    if (!response.ok) {
      throw new Error("Failed to generate PDF.");
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "polaroid-a4.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    statusText.textContent = "PDF downloaded. Reset to create a new page.";
    resetBtn.disabled = false;
  } catch (error) {
    state.locked = false;
    confirmBtn.disabled = false;
    naturalRotationToggle.disabled = false;
    imageInput.disabled = false;
    syncEditorPanel();
    statusText.textContent = error.message || "Something went wrong during PDF generation.";
  }
}

function handleReset() {
  cleanupObjectUrls();
  state.items = [];
  state.renderedItems = [];
  state.layout = null;
  state.selectedId = null;
  state.locked = false;
  naturalRotationToggle.disabled = false;
  imageInput.disabled = false;
  imageInput.value = "";
  renderPreview();
}

function calculateLayout(imageCount) {
  const { widthMm, heightMm, paddingMm, gapMm, cardWidthMm, cardHeightMm, imageWidthMm, imageHeightMm } = pageConstants;
  const framePaddingMm = (cardWidthMm - imageWidthMm) / 2;
  const captionSpaceMm = cardHeightMm - framePaddingMm - imageHeightMm;

  const columns = Math.max(1, Math.floor((widthMm - (2 * paddingMm) + gapMm) / (cardWidthMm + gapMm)));
  const rowsAvailable = Math.max(1, Math.floor((heightMm - (2 * paddingMm) + gapMm) / (cardHeightMm + gapMm)));

  return {
    columns,
    rows: rowsAvailable,
    cardWidthMm,
    cardHeightMm,
    imageWidthMm,
    imageHeightMm,
    paddingMm,
    gapMm,
    framePaddingMm,
    captionSpaceMm,
    maxItems: rowsAvailable * columns
  };
}

function getRandomRotation() {
  return Number(((Math.random() * 12) - 6).toFixed(2));
}

function probeImageDimensions(imageUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Image could not be loaded."));
    image.src = imageUrl;
  });
}

function cleanupObjectUrls() {
  state.items.forEach((item) => {
    if (item.imageUrl) {
      URL.revokeObjectURL(item.imageUrl);
    }
  });
}
