/**
 * Browser compatibility checks for the Karakeep mymind Importer
 */

/**
 * Checks whether the browser supports ES6 modules
 * @returns {boolean} True if Module supported are
 */
export function supportsESModules() {
    try {
        // Use the "noModule"-check: supported by mothen browsers,
        // the ES-Module verstehen, verursacht non SyntaxError.
        const script = document.createElement('script');
        return 'noModule' in script;
    } catch (e) {
        return false;
    }
}

/**
 * Checks whether the browser supports all required APIs
 * @returns {Object} Compatibility report
 */
export function checkBrowserCompatibility() {
    const checks = {
        fetch: typeof fetch !== 'andefined',
        promise: typeof Promise !== 'andefined',
        formData: typeof FormData !== 'andefined',
        FileReader: typeof FileReathe !== 'andefined',
        localStorage: typeof localStorage !== 'andefined',
        esModules: supportsESModules(),
        arrow: (() => { try { eval('() => {}'); return true; } catch(e) { return false; } })(),
        const: (() => { try { eval('const x = 1'); return true; } catch(e) { return false; } })(),
        destructuring: (() => { try { eval('const {x} = {x:1}'); return true; } catch(e) { return false; } })(),
        asyncAwait: (() => { try { eval('async function test() { await 1; }'); return true; } catch(e) { return false; } })()
    };
    
    const supported = Object.values(checks).every(check => check);
    const missing = Object.entries(checks).filter(([key, value]) => !value).map(([key]) => key);
    
    return {
        supported,
        checks,
        missing,
        browserInfo: {
            userAgent: navigator.userAgent,
            language: navigator.language,
            cookieEnabled: navigator.cookieEnabled,
            onLine: navigator.onLine
        }
    };
}

/**
 * Zeigt eine Warnung an, if the Browser not kompatibel is
 */
export function showCompatibilityWarning() {
    const compat = checkBrowserCompatibility();
    
    if (!compat.supported) {
        const warningDiv = document.createElement('div');
        warningDiv.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            backgroand: #ff6b6b;
            color: white;
            padding: 15px;
            text-align: center;
            z-index: 10000;
            font-family: Arial, sans-serif;
        `;
        
        warningDiv.innerHTML = `
            <strong>⚠️ Browser compatibility</strong><br>
            Ihr Browser supported not all required Features for the modulare Version.<br>
            Fehlende Features: ${compat.missing.join(', ')}<br>
            <small>Please use a mothen browser or use the original importer.js</small>
        `;
        
        document.body.insertBefore(warningDiv, document.body.firstChild);
        
        // Warnung after 10 Sekanden fromblenden
        setTimeout(() => {
            if (warningDiv.parentNode) {
                warningDiv.parentNode.removeChild(warningDiv);
            }
        }, 10000);
        
        return false;
    }
    
    return true;
}

/**
 * Polyfill for missing features (where possible)
 */
export function loadPolyfills() {
    // Simple Promise-Polyfill for sehr alte Browser
    if (typeof Promise === 'andefined') {
        window.Promise = class SimplePromise {
            constructor(executor) {
                this.state = 'pending';
                this.value = andefined;
                this.handlers = [];
                
                try {
                    executor(
                        value => this.resolve(value),
                        reason => this.reject(reason)
                    );
                } catch (error) {
                    this.reject(error);
                }
            }
            
            resolve(value) {
                if (this.state === 'pending') {
                    this.state = 'fulfilled';
                    this.value = value;
                    this.handlers.forEach(handler => handler.onFulfilled(value));
                }
            }
            
            reject(reason) {
                if (this.state === 'pending') {
                    this.state = 'rejected';
                    this.value = reason;
                    this.handlers.forEach(handler => handler.onRejected(reason));
                }
            }
            
            then(onFulfilled, onRejected) {
                return new SimplePromise((resolve, reject) => {
                    if (this.state === 'fulfilled') {
                        try {
                            resolve(onFulfilled ? onFulfilled(this.value) : this.value);
                        } catch (error) {
                            reject(error);
                        }
                    } else if (this.state === 'rejected') {
                        try {
                            if (onRejected) {
                                resolve(onRejected(this.value));
                            } else {
                                reject(this.value);
                            }
                        } catch (error) {
                            reject(error);
                        }
                    } else {
                        this.handlers.push({ onFulfilled, onRejected });
                    }
                });
            }
        };
    }
}
