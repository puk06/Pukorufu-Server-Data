const axios = require("axios");
require("dotenv").config();
const fs = require("node:fs");

const OWNER = "puk06";
const REPO = "VRC-Avatar-Explorer";
const TOKEN = process.env.GITHUB_TOKEN;

const api = axios.create({
    baseURL: "https://api.github.com",
    headers: {
        Authorization: `Bearer ${TOKEN}`,
        "User-Agent": "release-aggregator"
    }
});

async function getLatestReleases(count = 5) {
    const res = await api.get(`/repos/${OWNER}/${REPO}/releases`, {
        params: {
            per_page: count,
            page: 1
        }
    });
    return res.data;
}

function classify(lines) {
    const result = {
        Added: [],
        Fixed: [],
        Changed: []
    };

    function capitalizeFirst(text) {
        if (!text) {
            return text;
        }

        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    for (let msg of lines) {
        const normalized = msg.toLowerCase();
        
        msg = msg.replace(/^\w+(\(.+\))?:\s*/, "");
        msg = capitalizeFirst(msg);

        if (normalized.startsWith("feat")) {
            result.Added.push(msg);
        } else if (normalized.startsWith("fix")) {
            result.Fixed.push(msg);
        } else {
            result.Changed.push(msg);
        }
    }
    
    for (const key in result) {
        result[key] = [...new Set(result[key])];
    }

    return result;
}

function extractWhatsChangedLines(body) {
    if (!body) {
        return [];
    }

    const lines = body.split(/\r?\n/);
    const startIndex = lines.findIndex(line => /^#{1,6}\s*what'?s changed\s*$/i.test(line.trim()));

    if (startIndex === -1) {
        return [];
    }

    const extracted = [];

    for (let i = startIndex + 1; i < lines.length; i++) {
        const line = lines[i].trim();

        if (/^#{1,6}\s+/.test(line)) {
            break;
        }

        if (!line || !/^[-*]\s+/.test(line)) {
            continue;
        }

        let item = line.replace(/^[-*]\s+/, "");
        item = item.replace(/(\s+by\s+@\S+).*/i, "$1");
        extracted.push(item.trim());
    }

    return extracted;
}

function normalizeVersion(tagName) {
    return tagName.startsWith("v")
        ? tagName.slice(1).replace(/-stable$/, "")
        : tagName.replace(/-stable$/, "");
}

function extractDownloadUrls(assets, tagName) {
    const version = normalizeVersion(tagName);
    const urls = {};
    
    const platformPatterns = [
        { key: "flatpak-aarch64", pattern: /com\.github\.puk06\.vrc_avatar_explorer-aarch64\.flatpak$/ },
        { key: "flatpak-x86_64", pattern: /com\.github\.puk06\.vrc_avatar_explorer-x86_64\.flatpak$/ },
        { key: "linux-arm64-appimage", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-linux-arm64\\.AppImage$`) },
        { key: "linux-arm64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-linux-arm64\\.tar\\.gz$`) },
        { key: "linux-x64-appimage", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-linux-x64\\.AppImage$`) },
        { key: "linux-musl-x64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-linux-musl-x64\\.tar\\.gz$`) },
        { key: "linux-x64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-linux-x64\\.tar\\.gz$`) },
        { key: "osx-arm64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-osx-arm64\\.zip$`) },
        { key: "win-arm64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-win-arm64_setup\\.exe$`) },
        { key: "win-x64", pattern: new RegExp(`VRC-Avatar-Explorer_${escapeRegex(version)}-win-x64_setup\\.exe$`) }
    ];
    
    for (const asset of assets) {
        for (const { key, pattern } of platformPatterns) {
            if (pattern.test(asset.name)) {
                const sha256 = asset.digest ? asset.digest.replace(/^sha256:/, "") : null;
                urls[key] = {
                    Url: asset.browser_download_url,
                    Sha256: sha256
                };
                break;
            }
        }
    }
    
    return urls;
}

function escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function main() {
    const outputPath = "../../Update-Check-Server/avatarexplorerv2.json";
    let existingReleases = [];

    if (fs.existsSync(outputPath)) {
        const existingData = JSON.parse(fs.readFileSync(outputPath, "utf-8"));
        existingReleases = existingData.Releases || [];
    }

    const releases = await getLatestReleases(5);
    const existingVersions = new Set(existingReleases.map(r => r.Version));

    const sorted = releases.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const newReleases = [];

    for (const element of sorted) {
        const current = element;
        const version = normalizeVersion(current.tag_name);

        if (existingVersions.has(version)) {
            continue;
        }

        const whatsChangedLines = extractWhatsChangedLines(current.body);
        const changeLogs = classify(whatsChangedLines);

        const date = new Date(current.published_at);
        const jstDate = new Date(date.getTime() + (9 * 60 * 60 * 1000));
        const releaseDateStr = jstDate.toISOString().split("T")[0];

        newReleases.push({
            Version: version,
            ReleaseDate: releaseDateStr,
            ChangeLogs: changeLogs,
            ReleaseUrl: "https://github.com/puk06/VRC-Avatar-Explorer/releases/tag/" + current.tag_name,
            DownloadUrls: extractDownloadUrls(current.assets, current.tag_name)
        });
    }

    const result = [...newReleases.reverse(), ...existingReleases];

    const output = {
        Releases: result
    };

    fs.writeFileSync(
        outputPath,
        JSON.stringify(output, null, 4),
        "utf-8"
    );

    console.log(`${newReleases.length}件の新規リリースを追加しました！`);
}

main().catch(console.error);
