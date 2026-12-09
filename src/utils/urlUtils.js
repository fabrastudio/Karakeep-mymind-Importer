/**
 * URL utilities for the Karakeep mymind Importer
 */

/**
 * Checks whether a string is a valid HTTP(S) URL
 * @param {string} urlStr - The URL string to check
 * @returns {boolean} True if es eine valide HTTP(S) URL is
 */
export function isValidHttpUrl(urlStr) {
    if (!urlStr || typeof urlStr !== 'string') return false;
    try {
        const u = new URL(urlStr);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

/**
 * Normalizes the card type based on the URL and CSV type. Returns 'link' or 'text'.
 * @param {string} url - The URL the Card
 * @param {string} csvType - The Typ from the CSV
 * @returns {string} 'link' othe 'text'
 */
export function resolveBookmarkType(url, csvType) {
    const raw = String(csvType || '').trim().toLowerCase();
    const rawSuggestsLink = raw === 'link' || raw === 'url' || raw === 'bookmark';
    if (isValidHttpUrl(url) || rawSuggestsLink) return 'link';
    return 'text';
}

/**
 * Extrahiert the Domain from a URL
 * @param {string} url - The URL
 * @returns {string} The Domain othe leerer String at errorn
 */
export function extractDomain(url) {
    if (!isValidHttpUrl(url)) return '';
    
    try {
        const u = new URL(url);
        return u.hostname;
    } catch (_) {
        return '';
    }
}

/**
 * Normalizes eine URL (removed Tracking-Parameter, etc.)
 * @param {string} url - The zu normalisierende URL
 * @returns {string} The normalisierte URL
 */
export function normalizeUrl(url) {
    if (!isValidHttpUrl(url)) return url;
    
    try {
        const u = new URL(url);
        
        // Remove common tracking parameters
        const trackingParams = [
            'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
            'fbclid', 'gclid', 'msclkid', 'twclid',
            '_ga', '_gid', 'mc_cid', 'mc_eid',
            'ref', 'source', 'campaign'
        ];
        
        trackingParams.forEach(param => {
            u.searchParams.delete(param);
        });
        
        return u.toString();
    } catch (_) {
        return url;
    }
}

/**
 * Checks whether a URL belongs to a known social media platform
 * @param {string} url - The URL to check
 * @returns {boolean} True if es eine Social Media URL is
 */
export function isSocialMediaUrl(url) {
    if (!isValidHttpUrl(url)) return false;
    
    const domain = extractDomain(url).toLowerCase();
    const socialDomains = [
        'twitter.com', 'x.com', 'facebook.com', 'instagram.com',
        'linkedin.com', 'youtube.com', 'tiktok.com', 'reddit.com',
        'pinterest.com', 'snapchat.com', 'discord.com', 'telegram.org',
        'whatsapp.com', 'medium.com', 'tumblr.com'
    ];
    
    return socialDomains.some(socialDomain => 
        domain === socialDomain || domain.endsWith('.' + socialDomain)
    );
}

/**
 * Checks whether a URL belongs to a video service
 * @param {string} url - The URL to check
 * @returns {boolean} True if es eine Video-URL is
 */
export function isVideoUrl(url) {
    if (!isValidHttpUrl(url)) return false;
    
    const domain = extractDomain(url).toLowerCase();
    const videoDomains = [
        'youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com',
        'twitch.tv', 'netflix.com', 'amazon.com', 'hulu.com',
        'disney.com', 'hbo.com', 'crunchyroll.com'
    ];
    
    return videoDomains.some(videoDomain => 
        domain === videoDomain || domain.endsWith('.' + videoDomain)
    );
}

/**
 * Checks whether a URL belongs to a news/blog service
 * @param {string} url - The URL to check
 * @returns {boolean} True if es eine News/Blog-URL is
 */
export function isNewsUrl(url) {
    if (!isValidHttpUrl(url)) return false;
    
    const domain = extractDomain(url).toLowerCase();
    const newsDomains = [
        'bbc.com', 'cnn.com', 'reuters.com', 'ap.org',
        'nytimes.com', 'washingtonpost.com', 'theguardian.com',
        'techcrunch.com', 'ars-technica.com', 'wired.com',
        'spiegel.de', 'zeit.de', 'faz.net', 'sueddeutsche.de'
    ];
    
    return newsDomains.some(newsDomain => 
        domain === newsDomain || domain.endsWith('.' + newsDomain)
    );
}

/**
 * Kategorisiert eine URL based auf ihrer Domain
 * @param {string} url - The zu kategorisierende URL
 * @returns {string} The Kategorie ('social', 'video', 'news', 'unknown')
 */
export function categorizeUrl(url) {
    if (!isValidHttpUrl(url)) return 'unknown';
    
    if (isSocialMediaUrl(url)) return 'social';
    if (isVideoUrl(url)) return 'video';
    if (isNewsUrl(url)) return 'news';
    
    return 'unknown';
}
