const fs = require("fs");
const path = require("path");

const imagesFolder = path.join(__dirname, "..", "public", "images");
const photoTypes = [".jpg", ".jpeg", ".png", ".webp", ".avif"];

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// Shows the real value, or a marked gap when it is still empty
function fill(value, label) {
    return value ? escapeHtml(value) : `<span class="gap">${escapeHtml(label)}</span>`;
}

// Lists the photos in a folder as { name: web address }
function listPhotos(folder, webPath) {
    if (!fs.existsSync(folder)) {
        return {};
    }
    const photos = {};
    for (const file of fs.readdirSync(folder)) {
        const { name, ext } = path.parse(file);
        if (photoTypes.includes(ext.toLowerCase())) {
            photos[name.toLowerCase()] = `${webPath}/${encodeURIComponent(file)}`;
        }
    }
    return photos;
}

const realPhotos = () => listPhotos(imagesFolder, "/images");
const samplePhotos = () => listPhotos(path.join(imagesFolder, "samples"), "/images/samples");

// Uses your own photo from public/images first, then the temporary sample. Returns null if there is neither
function findPhoto(name) {
    return realPhotos()[name] || samplePhotos()[name] || null;
}

// True while any sample photo has not been replaced yet
function usesSamplePhotos() {
    const real = realPhotos();
    return Object.keys(samplePhotos()).some((name) => !real[name]);
}

module.exports = { fill, findPhoto, usesSamplePhotos };
