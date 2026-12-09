/**
 * Clubworx trial class booking (front-end form).
 */

class TrialClassBookingManager {
    constructor() {
        // Form state management
        this.formData = {};
        this.isSubmitting = false;
        this.currentStep = 1;
        this.weekOffset = 0;
        this.maxWeekOffset = 3;
        this.selectedDateKey = '';
        
        // Base URL for API calls - use WordPress REST API
        this.baseUrl = typeof clubworxBookingSettings !== 'undefined' ? clubworxBookingSettings.restUrl : '/wp-json/clubworx/v1/';
        this.restNonce = typeof clubworxBookingSettings !== 'undefined' ? clubworxBookingSettings.restNonce : '';
        
        // DOM elements (will be set after DOM ready)
        this.elements = {};
        
        // Age group options for different groups
        this.ageGroupOptions = {
            kids: [
                { value: 'under6', text: '5–7 years' },
                { value: 'over6', text: '8–12 years' }
            ],
            teens: [
                { value: 'under13', text: 'Under 13 years' },
                { value: 'over13', text: 'Over 13 years' }
            ],
            adults: [
                { value: 'general', text: 'General' }
            ]
        };
        
        // Schedule data will be loaded dynamically from API
        this.schedule = null;
        this.scheduleLoaded = false;
        
        // Form validation rules
        this.validationRules = {
            firstName: { required: true, minLength: 2 },
            lastName: { required: true, minLength: 2 },
            email: { required: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
            phone: { required: true, pattern: /^(0[1-9][\d\s]{8,9}|[\+]?[1-9][\d\s]{0,20})$/ },
            programInfo: { required: true },
            day: { required: true },
            class: { required: true }
        };
        
        // Initialize when DOM is ready
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.init());
        } else {
            this.init();
        }
    }

    isMasterForm() {
        const mode = typeof clubworxBookingFormMode !== 'undefined' ? clubworxBookingFormMode : {};
        if (mode.masterForm) {
            return true;
        }
        const form = document.getElementById('trialBookingForm');
        const wrap = form ? form.closest('.clubworx-booking-wrapper') : document.querySelector('.clubworx-booking-wrapper');
        return !!(wrap && wrap.getAttribute('data-master-form') === 'true');
    }

    getAccountSlug() {
        const cfg = typeof clubworxBookingSettings !== 'undefined' ? clubworxBookingSettings : {};
        const def = cfg.defaultLocation || 'primary';
        const form = document.getElementById('trialBookingForm');
        const wrap = form ? form.closest('.clubworx-booking-wrapper') : document.querySelector('.clubworx-booking-wrapper');

        if (this.isMasterForm()) {
            const locationSelect = document.getElementById('clubworxLocationSelect');
            if (locationSelect && locationSelect.value && String(locationSelect.value).trim()) {
                return String(locationSelect.value).trim();
            }
            return '';
        }

        const ds = wrap && wrap.getAttribute('data-account');
        if (ds && String(ds).trim()) {
            return String(ds).trim();
        }
        const hid = form ? form.querySelector('input[name="clubworx_account"]') : null;
        if (hid && hid.value && String(hid.value).trim()) {
            return String(hid.value).trim();
        }
        return def;
    }

    setActiveLocation(slug) {
        const form = document.getElementById('trialBookingForm');
        const wrap = form ? form.closest('.clubworx-booking-wrapper') : document.querySelector('.clubworx-booking-wrapper');
        const accountField = document.getElementById('clubworxAccountField');
        const value = slug ? String(slug).trim() : '';

        if (wrap) {
            wrap.setAttribute('data-account', value);
        }
        if (accountField) {
            accountField.value = value;
        }
    }

    getCxSettings() {
        const cfg = typeof clubworxBookingSettings !== 'undefined' ? clubworxBookingSettings : {};
        const slug = this.getAccountSlug();
        const loc = cfg.locations && cfg.locations[slug] ? cfg.locations[slug] : {};
        return Object.assign({}, cfg, loc);
    }

    withAccountPayload(body) {
        const slug = this.getAccountSlug();
        const base = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {};
        return Object.assign({}, base, { account: slug });
    }

    getClubDisplayName() {
        const n = this.getCxSettings().clubDisplayName;
        return n && String(n).trim() ? String(n).trim() : document.title || 'Club';
    }

    getClubWebsiteUrl() {
        const u = this.getCxSettings().clubWebsiteUrl;
        return u && String(u).trim() ? String(u).trim() : window.location.origin + '/';
    }

    getTrialIntro() {
        const t = this.getCxSettings().trialEventIntro;
        return t && String(t).trim() ? String(t).trim() : 'Trial class';
    }

    getIcsDomain() {
        const d = this.getCxSettings().icsUidDomain;
        const raw = d && String(d).trim() ? String(d).trim() : window.location.hostname || 'localhost';
        return raw.replace(/[^a-zA-Z0-9.-]/g, '') || 'localhost';
    }

    getGaCurrency() {
        const c = this.getCxSettings().ga4Currency;
        return c && String(c).length === 3 ? String(c).toUpperCase() : 'USD';
    }

    pushOrGtagEvent(eventName, params) {
        const mode = this.getCxSettings().analyticsMode || 'none';
        if (mode === 'gtm') {
            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({ event: eventName, ...params });
            return;
        }
        if (mode === 'ga4' && typeof gtag === 'function') {
            gtag('event', eventName, params);
        }
    }
    
    async init() {
        console.log('🥋 Clubworx booking form initialized');
        try {
            this.cacheElements();
            console.log('✅ Elements cached successfully');
            
            // Initialize attribution tracker - ensure it's available
            try {
                if (typeof AttributionTracker !== 'undefined') {
                    this.attributionTracker = new AttributionTracker();
                    console.log('✅ Attribution tracker initialized');
                } else {
                    console.error('❌ AttributionTracker class not found - check script loading order');
                    // Wait a bit for script to load, then try again
                    setTimeout(() => {
                        if (typeof AttributionTracker !== 'undefined') {
                            this.attributionTracker = new AttributionTracker();
                            console.log('✅ Attribution tracker initialized (delayed)');
                        } else {
                            console.error('❌ AttributionTracker still not available');
                        }
                    }, 100);
                }
            } catch (attrError) {
                console.error('❌ Attribution tracker failed to initialize:', attrError.message);
                this.attributionTracker = null;
            }
            
            // Load schedule data from API (master form waits for location selection)
            if (this.isMasterForm() && !this.getAccountSlug()) {
                this.updateFormStatus('Select a location to continue', 'processing');
                console.log('📍 Master form — waiting for location selection');

                if (this.elements.locationSelect && this.elements.locationSelect.options.length === 2) {
                    this.elements.locationSelect.selectedIndex = 1;
                    await this.handleLocationChange();
                }
            } else {
                await this.loadScheduleData();
            }
            
            this.bindEvents();
            console.log('✅ Events bound successfully');
            
            if (this.scheduleLoaded) {
                this.updateFormStatus('', 'ready');
                console.log('✅ Form status updated');
            }
        } catch (error) {
            console.error('❌ Initialization error:', error);
            this.updateFormStatus('Failed to load schedule data', 'error');
        }
    }
    
    // Load schedule data dynamically from API
    async loadScheduleData() {
        const accountSlug = this.getAccountSlug();
        if (!accountSlug) {
            this.schedule = null;
            this.scheduleLoaded = false;
            this.updateFormStatus('Select a location to continue', 'processing');
            return;
        }

        console.log('📅 Loading schedule data from API for', accountSlug);
        this.updateFormStatus('Loading schedule...', 'processing');
        
        try {
            const account = encodeURIComponent(accountSlug);
            const response = await fetch(`${this.baseUrl}schedule-simple?account=${account}`, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'X-WP-Nonce': this.restNonce
                }
            });
            
            if (!response.ok) {
                throw new Error(`Schedule API error: ${response.status}`);
            }
            
            const result = await response.json();
            console.log('📊 Schedule data received:', result);
            
            if (result.success && result.schedule) {
                this.schedule = result.schedule;
                this.scheduleLoaded = true;
                this.updateFormStatus('', 'ready');
                console.log('✅ Schedule data loaded successfully');
                console.log('📋 Available programs:', {
                    kids_under6_days: Object.keys((this.schedule.kids || {}).under6 || {}),
                    kids_over6_days: Object.keys((this.schedule.kids || {}).over6 || {}),
                    teens_days: Object.keys(this.schedule.teens || {}),
                    adults_general_days: Object.keys((this.schedule.adults || {}).general || {}),
                    adults_foundations_days: Object.keys((this.schedule.adults || {}).foundations || {}),
                    womens_days: Object.keys(this.schedule.women || {})
                });
            } else {
                throw new Error('Invalid schedule data received');
            }
            
        } catch (error) {
            console.error('❌ Failed to load schedule data:', error);
            this.updateFormStatus('Failed to load schedule data', 'error');
            // Fallback to basic schedule structure to prevent total failure
            this.schedule = {
                kids: { under6: {}, over6: {} },
                teens: {},
                adults: { general: {}, foundations: {} },
                women: {}
            };
            this.scheduleLoaded = false;
            throw error; // Re-throw to be handled by init()
        }
    }
    
    // Cache DOM elements for performance (pattern from performance-management.js:39-40)
    cacheElements() {
        const wrapper = document.querySelector('.clubworx-booking-wrapper');
        this.elements = {
            form: document.getElementById('trialBookingForm'),
            formStatus: document.getElementById('formStatus'),
            submitBtn: document.getElementById('clubworxConfirmSubmit') || document.querySelector('.submit-btn'),
            modal: document.getElementById('confirmationModal'),
            modalTitle: document.getElementById('confirmTitle'),
            modalMessage: document.getElementById('confirmMessage'),
            modalOk: document.getElementById('confirmOk'),
            addToCalendar: document.getElementById('addToCalendar'),
            loadingOverlay: document.getElementById('loadingOverlay'),
            loadingText: document.getElementById('loadingText'),
            
            // Form fields
            firstName: document.getElementById('firstName'),
            lastName: document.getElementById('lastName'),
            email: document.getElementById('email'),
            phone: document.getElementById('phone'),
            programInfo: document.getElementById('programInfo'),
            ageGroup: document.getElementById('ageGroup'),
            day: document.getElementById('day'),
            class: document.getElementById('class'),
            experience: document.getElementById('experience'),
            goals: document.getElementById('goals'),
            
            // Containers for show/hide logic
            bookingSection: document.getElementById('bookingSection'),
            ageGroupContainer: document.getElementById('ageGroupContainer'),
            ageGroupLabel: document.getElementById('ageGroupLabel'),
            dayContainer: document.getElementById('dayContainer'),
            classContainer: document.getElementById('classContainer'),

            wrapper: wrapper,
            accountField: document.getElementById('clubworxAccountField'),
            locationSelect: document.getElementById('clubworxLocationSelect'),

            // Multi-step UI
            stepSections: wrapper ? Array.from(wrapper.querySelectorAll('[data-book-step]')) : [],
            progressItems: wrapper ? Array.from(wrapper.querySelectorAll('[data-progress-step]')) : [],
            locationCards: document.getElementById('clubworxLocationCards'),
            programBlock: wrapper ? wrapper.querySelector('[data-choice-block="program"]') : null,
            programCards: document.getElementById('clubworxProgramCards'),
            ageBlock: document.getElementById('clubworxAgeBlock'),
            ageCards: document.getElementById('clubworxAgeCards'),
            ageStepNum: document.getElementById('clubworxAgeStepNum'),
            dateBlock: document.getElementById('clubworxDateBlock'),
            dateStepNum: document.getElementById('clubworxDateStepNum'),
            weekStrip: document.getElementById('clubworxWeekStrip'),
            weekLabel: document.getElementById('clubworxWeekLabel'),
            sessionList: document.getElementById('clubworxSessionList'),
            dateHint: document.getElementById('clubworxDateHint'),
            step1Next: wrapper ? wrapper.querySelector('[data-book-step="1"] [data-next-step]') : null,
            summaryClass: wrapper ? wrapper.querySelector('[data-summary-class]') : null,
            summaryName: wrapper ? wrapper.querySelector('[data-summary-name]') : null,
            summaryContact: wrapper ? wrapper.querySelector('[data-summary-contact]') : null,
            summaryMessage: wrapper ? wrapper.querySelector('[data-summary-message]') : null,
            summaryMessageRow: wrapper ? wrapper.querySelector('[data-summary-message-row]') : null
        };
    }
    
    // Bind event handlers
    bindEvents() {
        // Form submission
        this.elements.form.addEventListener('submit', (e) => this.handleFormSubmit(e));
        
        // Modal close with redirect
        this.elements.modalOk.addEventListener('click', () => this.handleModalClose());
        
        // Add to calendar
        this.elements.addToCalendar.addEventListener('click', () => this.handleAddToCalendar());
        
        // Modal background click to close
        this.elements.modal.addEventListener('click', (e) => {
            if (e.target === this.elements.modal) {
                this.handleModalClose();
            }
        });
        
        // Real-time validation and form start tracking
        let formStartTracked = false;
        Object.keys(this.validationRules).forEach(fieldName => {
            const element = this.elements[fieldName];
            if (element) {
                element.addEventListener('blur', () => this.validateField(fieldName));
                element.addEventListener('input', () => {
                    this.clearFieldError(fieldName);
                    // Track form start on first input
                    if (!formStartTracked) {
                        this.trackGA4FormStart();
                        formStartTracked = true;
                    }
                });
            }
        });
        
        // Location selection (master form)
        if (this.elements.locationSelect) {
            this.elements.locationSelect.addEventListener('change', () => {
                this.clearFieldError('locationSelect');
                this.handleLocationChange();
            });
        }

        // Program info selection handler
        if (this.elements.programInfo) {
            this.elements.programInfo.addEventListener('change', () => this.handleProgramInfoChange());
            console.log('✅ Program info change event bound');
        } else {
            console.error('❌ Program info element not found');
        }
        
        // Cascading dropdown handlers
        console.log('🔗 Binding cascading dropdown events...');
        
        if (this.elements.ageGroup) {
            this.elements.ageGroup.addEventListener('change', () => this.handleAgeGroupChange());
            console.log('✅ Age group change event bound');
        } else {
            console.error('❌ Age group element not found');
        }
        
        if (this.elements.day) {
            this.elements.day.addEventListener('change', () => this.handleDayChange());
            console.log('✅ Day change event bound');
        } else {
            console.error('❌ Day element not found');
        }

        if (this.elements.class) {
            this.elements.class.addEventListener('change', () => this.updateStep1NextState());
        }

        this.bindStepUiEvents();
        this.initStepUi();
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => this.handleKeyboard(e));
    }

    bindStepUiEvents() {
        const wrapper = this.elements.wrapper;
        if (!wrapper) {
            return;
        }

        if (this.elements.locationCards) {
            this.elements.locationCards.addEventListener('click', (e) => {
                const card = e.target.closest('[data-location]');
                if (!card || !this.elements.locationSelect) {
                    return;
                }
                const slug = card.getAttribute('data-location');
                this.setChoiceSelected(this.elements.locationCards, card);
                if (this.elements.locationSelect.value !== slug) {
                    this.elements.locationSelect.value = slug;
                    this.handleLocationChange();
                }
            });
        }

        if (this.elements.programCards) {
            this.elements.programCards.addEventListener('click', (e) => {
                const card = e.target.closest('[data-program]');
                if (!card || !this.elements.programInfo) {
                    return;
                }
                const program = card.getAttribute('data-program');
                this.setChoiceSelected(this.elements.programCards, card);
                if (this.elements.programInfo.value !== program) {
                    this.elements.programInfo.value = program;
                    this.handleProgramInfoChange();
                }
            });
        }

        if (this.elements.ageCards) {
            this.elements.ageCards.addEventListener('click', (e) => {
                const card = e.target.closest('[data-age]');
                if (!card || !this.elements.ageGroup) {
                    return;
                }
                const age = card.getAttribute('data-age');
                this.setChoiceSelected(this.elements.ageCards, card);
                if (this.elements.ageGroup.value !== age) {
                    this.elements.ageGroup.value = age;
                    this.handleAgeGroupChange();
                }
            });
        }

        wrapper.querySelectorAll('[data-week-delta]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const delta = Number(btn.getAttribute('data-week-delta')) || 0;
                const next = this.weekOffset + delta;
                if (next < 0 || next > this.maxWeekOffset) {
                    return;
                }
                this.weekOffset = next;
                this.renderWeekStrip();
            });
        });

        wrapper.querySelectorAll('[data-next-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = Number(btn.getAttribute('data-next-step'));
                this.handleNextStep(next);
            });
        });

        wrapper.querySelectorAll('[data-back-step]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const back = Number(btn.getAttribute('data-back-step'));
                this.goToStep(back);
            });
        });
    }

    initStepUi() {
        this.goToStep(1, false);
        if (this.getAccountSlug()) {
            this.showProgramBlock();
            this.syncLocationCardSelection();
            this.applyLockedProgram();
        } else {
            this.hideProgramCascade();
        }
        this.updateStep1NextState();
        this.updateChoiceBlockFocus();
    }

    getLockedProgram() {
        const mode = typeof clubworxBookingFormMode !== 'undefined' ? clubworxBookingFormMode : {};
        if (mode.lockedProgram && String(mode.lockedProgram).trim()) {
            return String(mode.lockedProgram).trim();
        }
        const wrap = this.elements.wrapper;
        const ds = wrap ? wrap.getAttribute('data-program') : '';
        return ds && String(ds).trim() ? String(ds).trim() : '';
    }

    applyLockedProgram() {
        const locked = this.getLockedProgram();
        if (!locked || !this.elements.programInfo) {
            return;
        }
        // Wait until a location/schedule is ready (master form picks gym first).
        if (!this.getAccountSlug() || !this.scheduleLoaded) {
            return;
        }
        if (this.elements.programInfo.value !== locked) {
            this.elements.programInfo.value = locked;
        }
        // Locked programme is already visible in the template; kick the schedule cascade.
        this.handleProgramInfoChange();
        this.updateChoiceBlockFocus();
    }

    hasLocationStep() {
        return this.isMasterForm() || !!(this.elements.wrapper && this.elements.wrapper.getAttribute('data-location-label'));
    }

    classStepBaseNumber() {
        // Gym (optional) → Programme → Age (optional) → Date
        return this.hasLocationStep() ? 2 : 1;
    }

    setChoiceSelected(container, selected) {
        if (!container) {
            return;
        }
        container.querySelectorAll('.clubworx-choice-card, [role="option"]').forEach((el) => {
            el.classList.remove('is-selected');
            el.setAttribute('aria-selected', 'false');
        });
        if (selected) {
            selected.classList.add('is-selected');
            selected.setAttribute('aria-selected', 'true');
        }
    }

    syncLocationCardSelection() {
        const slug = this.getAccountSlug();
        if (!this.elements.locationCards || !slug) {
            return;
        }
        const card = this.elements.locationCards.querySelector(`[data-location="${slug}"]`);
        if (card) {
            this.setChoiceSelected(this.elements.locationCards, card);
        }
        if (this.elements.locationSelect && this.elements.locationSelect.value !== slug) {
            this.elements.locationSelect.value = slug;
        }
    }

    showProgramBlock() {
        this.revealChoiceBlock(this.elements.programBlock);
    }

    hideProgramCascade() {
        if (this.elements.programBlock && this.isMasterForm() && !this.getAccountSlug()) {
            this.elements.programBlock.hidden = true;
            this.elements.programBlock.classList.remove('is-revealing', 'is-current');
        }
        this.hideAgeBlock();
        this.hideDateBlock();
        this.clearSessionList();
        this.updateStep1NextState();
        this.updateChoiceBlockFocus();
    }

    showAgeBlock() {
        this.updateAgeStepNumber();
        this.revealChoiceBlock(this.elements.ageBlock);
    }

    hideAgeBlock() {
        if (this.elements.ageBlock) {
            this.elements.ageBlock.hidden = true;
            this.elements.ageBlock.classList.remove('is-revealing', 'is-current');
        }
        if (this.elements.ageCards) {
            this.elements.ageCards.innerHTML = '';
        }
    }

    showDateBlock() {
        this.updateDateStepNumber();
        this.revealChoiceBlock(this.elements.dateBlock);
    }

    hideDateBlock() {
        if (this.elements.dateBlock) {
            this.elements.dateBlock.hidden = true;
            this.elements.dateBlock.classList.remove('is-revealing', 'is-current');
        }
        if (this.elements.weekStrip) {
            this.elements.weekStrip.innerHTML = '';
        }
        this.clearSessionList();
        this.selectedDateKey = '';
    }

    programNeedsAgeStep(program) {
        return program === 'kids' || program === 'teens';
    }

    updateAgeStepNumber() {
        if (!this.elements.ageStepNum) {
            return;
        }
        // Programme is classStepBaseNumber(); age is the next visible sub-step.
        this.elements.ageStepNum.textContent = String(this.classStepBaseNumber() + 1);
    }

    updateDateStepNumber() {
        if (!this.elements.dateStepNum) {
            return;
        }
        const program = this.elements.programInfo ? this.elements.programInfo.value : '';
        const needsAge = this.programNeedsAgeStep(program);
        // After programme (+ age when shown).
        let num = this.classStepBaseNumber() + 1;
        if (needsAge) {
            num += 1;
        }
        this.elements.dateStepNum.textContent = String(num);
    }

    clearSessionList() {
        if (this.elements.sessionList) {
            this.elements.sessionList.innerHTML = '';
            this.elements.sessionList.hidden = true;
        }
    }

    goToStep(step, focus = true) {
        const previous = this.currentStep;
        this.currentStep = step;

        this.elements.progressItems.forEach((item) => {
            const n = Number(item.getAttribute('data-progress-step'));
            item.classList.toggle('is-active', n === step);
            item.classList.toggle('is-complete', n < step);
            if (n === step) {
                item.setAttribute('aria-current', 'step');
            } else {
                item.removeAttribute('aria-current');
            }
        });

        if (step === 3) {
            this.renderReviewSummary();
        }

        const reduce = this.prefersReducedMotion();
        const showSection = (section) => {
            section.hidden = false;
            section.classList.remove('is-leaving');
            section.classList.add('is-entering');
            if (reduce) {
                section.classList.remove('is-entering');
                return;
            }
            // Force reflow so the enter transition runs.
            void section.offsetWidth;
            requestAnimationFrame(() => {
                section.classList.remove('is-entering');
            });
        };

        if (reduce || previous === step) {
            this.elements.stepSections.forEach((section) => {
                const n = Number(section.getAttribute('data-book-step'));
                section.hidden = n !== step;
                section.classList.remove('is-entering', 'is-leaving');
            });
        } else {
            const outgoing = this.elements.stepSections.find(
                (section) => Number(section.getAttribute('data-book-step')) === previous
            );
            const incoming = this.elements.stepSections.find(
                (section) => Number(section.getAttribute('data-book-step')) === step
            );

            if (outgoing && !outgoing.hidden) {
                outgoing.classList.add('is-leaving');
                if (incoming) {
                    // Crossfade: bring the next step in while the previous fades out.
                    showSection(incoming);
                }
                window.setTimeout(() => {
                    outgoing.hidden = true;
                    outgoing.classList.remove('is-leaving');
                }, 220);
            } else if (incoming) {
                this.elements.stepSections.forEach((section) => {
                    const n = Number(section.getAttribute('data-book-step'));
                    if (n !== step) {
                        section.hidden = true;
                        section.classList.remove('is-entering', 'is-leaving');
                    }
                });
                showSection(incoming);
            }
        }

        this.updateChoiceBlockFocus();

        if (focus && this.elements.wrapper) {
            const heading = this.elements.wrapper.querySelector(`[data-book-step="${step}"] h3`);
            if (heading) {
                heading.setAttribute('tabindex', '-1');
                heading.focus({ preventScroll: true });
            }
            this.elements.wrapper.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
    }

    revealChoiceBlock(block) {
        if (!block || !block.hidden) {
            if (block) {
                this.updateChoiceBlockFocus();
            }
            return;
        }
        block.hidden = false;
        if (this.prefersReducedMotion()) {
            this.updateChoiceBlockFocus();
            return;
        }
        block.classList.add('is-revealing');
        void block.offsetWidth;
        requestAnimationFrame(() => {
            block.classList.remove('is-revealing');
        });
        this.updateChoiceBlockFocus();
    }

    updateChoiceBlockFocus() {
        if (!this.elements.wrapper || this.currentStep !== 1) {
            return;
        }
        const blocks = Array.from(this.elements.wrapper.querySelectorAll('[data-choice-block]'))
            .filter((block) => !block.hidden);
        blocks.forEach((block) => block.classList.remove('is-current'));
        if (!blocks.length) {
            return;
        }

        const hasLocation = !!this.getAccountSlug();
        const program = this.elements.programInfo ? this.elements.programInfo.value : '';
        const age = this.elements.ageGroup ? this.elements.ageGroup.value : '';
        const needsAge = program === 'kids' || program === 'teens';
        const hasClass = !!(this.elements.class && this.elements.class.value);

        let currentKey = 'location';
        if (!hasLocation && this.isMasterForm()) {
            currentKey = 'location';
        } else if (!program) {
            currentKey = 'program';
        } else if (needsAge && !age) {
            currentKey = 'age';
        } else if (!hasClass) {
            currentKey = 'date';
        } else {
            currentKey = 'date';
        }

        const current = blocks.find((block) => block.getAttribute('data-choice-block') === currentKey) || blocks[blocks.length - 1];
        if (current) {
            current.classList.add('is-current');
        }
    }

    handleNextStep(next) {
        if (next === 2) {
            if (!this.elements.class || !this.elements.class.value) {
                this.updateFormStatus('Select a class time to continue', 'error');
                return;
            }
            this.updateFormStatus('', 'ready');
            this.goToStep(2);
            return;
        }
        if (next === 3) {
            const detailFields = ['firstName', 'lastName', 'email', 'phone'];
            let ok = true;
            detailFields.forEach((field) => {
                if (!this.validateField(field)) {
                    ok = false;
                }
            });
            if (!ok) {
                this.updateFormStatus('Please fix your details before reviewing', 'error');
                return;
            }
            this.updateFormStatus('', 'ready');
            this.renderReviewSummary();
            this.goToStep(3);
        }
    }

    updateStep1NextState() {
        if (!this.elements.step1Next) {
            return;
        }
        const ready = !!(this.elements.class && this.elements.class.value);
        this.elements.step1Next.disabled = !ready;
    }

    renderAgeCards(group) {
        if (!this.elements.ageCards) {
            return;
        }
        this.elements.ageCards.innerHTML = '';
        const options = this.ageGroupOptions[group] || [];
        if (options.length <= 1) {
            this.hideAgeBlock();
            return;
        }
        this.showAgeBlock();
        options.forEach((option) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'clubworx-choice-card';
            btn.setAttribute('role', 'option');
            btn.setAttribute('data-age', option.value);
            btn.setAttribute('aria-selected', this.elements.ageGroup && this.elements.ageGroup.value === option.value ? 'true' : 'false');
            if (this.elements.ageGroup && this.elements.ageGroup.value === option.value) {
                btn.classList.add('is-selected');
            }
            const strong = document.createElement('strong');
            strong.textContent = option.text;
            btn.appendChild(strong);
            this.elements.ageCards.appendChild(btn);
        });
    }

    getSydneyToday() {
        const parts = new Intl.DateTimeFormat('en-AU', {
            timeZone: 'Australia/Sydney',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric'
        }).formatToParts(new Date());
        const value = (type) => Number(parts.find((part) => part.type === type).value);
        return new Date(Date.UTC(value('year'), value('month') - 1, value('day'), 12));
    }

    dateKey(date) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    }

    addDays(date, days) {
        return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
    }

    weekdayKeyFromDate(date) {
        const keys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        return keys[date.getUTCDay()];
    }

    getAvailableWeekdayKeys() {
        if (!this.elements.day) {
            return [];
        }
        return Array.from(this.elements.day.options)
            .map((opt) => String(opt.value || '').toLowerCase())
            .filter(Boolean);
    }

    getClassesForWeekday(weekday) {
        const group = this.elements.programInfo ? this.elements.programInfo.value : '';
        const ageGroup = this.elements.ageGroup ? this.elements.ageGroup.value : '';
        if (!group || !weekday) {
            return [];
        }
        let availableClasses = [];
        if (group === 'kids') {
            availableClasses = this.filterKidsClassesByBracket(this.getKidsClassesForDay(weekday), ageGroup);
        } else if (group === 'teens') {
            availableClasses = this.getTeensClassesForDay(ageGroup, weekday);
        } else if (group === 'adults') {
            availableClasses = this.getAdultClassesForDay(weekday);
        } else if (group === 'women') {
            availableClasses = this.getWomenClassesForDay(weekday);
        }
        return [...new Set(availableClasses)].sort(this.compareClassTimes);
    }

    renderWeekStrip() {
        if (!this.elements.weekStrip || !this.elements.weekLabel) {
            return;
        }

        this.elements.weekStrip.innerHTML = '';
        this.clearSessionList();
        this.selectedDateKey = '';
        if (this.elements.class) {
            this.elements.class.value = '';
        }
        this.updateStep1NextState();

        const availableWeekdays = this.getAvailableWeekdayKeys();
        if (!this.getAccountSlug() || !this.elements.programInfo || !this.elements.programInfo.value) {
            this.hideDateBlock();
            if (this.elements.dateHint) {
                this.elements.dateHint.hidden = false;
                this.elements.dateHint.textContent = 'Select a gym and programme to see dates over the next four weeks.';
            }
            return;
        }

        this.showDateBlock();
        if (!availableWeekdays.length) {
            if (this.elements.dateHint) {
                this.elements.dateHint.hidden = false;
                this.elements.dateHint.textContent = this.formatNoClassesMessage(
                    this.elements.programInfo.value,
                    this.elements.ageGroup ? this.elements.ageGroup.value : null,
                    null
                );
            }
            return;
        }

        if (this.elements.dateHint) {
            this.elements.dateHint.hidden = true;
        }

        const today = this.getSydneyToday();
        const firstMonday = this.addDays(today, -((today.getUTCDay() + 6) % 7));
        const weekStart = this.addDays(firstMonday, this.weekOffset * 7);
        const weekEnd = this.addDays(weekStart, 6);
        const weekFmt = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const shortDay = new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'UTC' });
        const fullDate = new Intl.DateTimeFormat('en-AU', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC'
        });

        this.elements.weekLabel.textContent = `${weekFmt.format(weekStart)} – ${weekFmt.format(weekEnd)}`;
        const prevBtn = this.elements.wrapper.querySelector('[data-week-delta="-1"]');
        const nextBtn = this.elements.wrapper.querySelector('[data-week-delta="1"]');
        if (prevBtn) {
            prevBtn.disabled = this.weekOffset === 0;
        }
        if (nextBtn) {
            nextBtn.disabled = this.weekOffset >= this.maxWeekOffset;
        }

        let firstAvailable = null;
        for (let i = 0; i < 7; i += 1) {
            const date = this.addDays(weekStart, i);
            const key = this.dateKey(date);
            const weekday = this.weekdayKeyFromDate(date);
            const sessions = availableWeekdays.includes(weekday) ? this.getClassesForWeekday(weekday) : [];
            const isPast = key < this.dateKey(today);
            const btn = document.createElement('button');
            btn.type = 'button';
            const dayClasses = ['clubworx-day-choice'];
            if (isPast) {
                dayClasses.push('is-past');
            } else if (sessions.length > 0) {
                dayClasses.push('has-classes');
            } else {
                dayClasses.push('is-empty');
            }
            btn.className = dayClasses.join(' ');
            btn.setAttribute('role', 'option');
            btn.setAttribute('data-date', key);
            btn.setAttribute('data-weekday', weekday);
            btn.disabled = isPast || sessions.length === 0;

            const weekdayEl = document.createElement('span');
            weekdayEl.className = 'clubworx-day-choice__weekday';
            weekdayEl.textContent = shortDay.format(date);
            const numberEl = document.createElement('strong');
            numberEl.className = 'clubworx-day-choice__num';
            numberEl.textContent = String(date.getUTCDate());
            const availEl = document.createElement('small');
            availEl.className = 'clubworx-day-choice__avail';
            let availLabel = '';
            let availShort = '';
            if (isPast) {
                availLabel = 'Past';
                availShort = 'Past';
            } else if (!sessions.length) {
                availLabel = 'No trial';
                availShort = 'None';
            } else if (sessions.length === 1) {
                availLabel = '1 class';
                availShort = '1 class';
            } else {
                availLabel = `${sessions.length} classes`;
                availShort = `${sessions.length} cls`;
            }
            availEl.textContent = availShort;
            btn.setAttribute('aria-label', `${fullDate.format(date)}. ${availLabel}.`);
            btn.append(weekdayEl, numberEl, availEl);
            btn.addEventListener('click', () => this.chooseDate(date, weekday, sessions, btn));
            this.elements.weekStrip.appendChild(btn);

            if (!firstAvailable && !btn.disabled) {
                firstAvailable = { date, weekday, sessions, button: btn };
            }
        }

        if (firstAvailable) {
            this.chooseDate(firstAvailable.date, firstAvailable.weekday, firstAvailable.sessions, firstAvailable.button);
        } else if (this.elements.dateHint) {
            this.elements.dateHint.hidden = false;
            this.elements.dateHint.textContent = 'No trial classes this week. Try another week using the arrows above.';
        }
    }

    chooseDate(date, weekday, sessions, button) {
        this.selectedDateKey = this.dateKey(date);
        if (this.elements.weekStrip) {
            this.elements.weekStrip.querySelectorAll('.clubworx-day-choice').forEach((el) => {
                el.classList.toggle('is-selected', el === button);
                el.setAttribute('aria-selected', el === button ? 'true' : 'false');
            });
        }

        if (this.elements.day && this.elements.day.value !== weekday) {
            this.elements.day.value = weekday;
            this.handleDayChange();
        } else {
            this.renderSessionList(date, sessions);
        }

        // handleDayChange rebuilds class options; re-render sessions from current options
        const liveSessions = this.getClassesForWeekday(weekday);
        this.renderSessionList(date, liveSessions.length ? liveSessions : sessions);
    }

    renderSessionList(date, sessions) {
        if (!this.elements.sessionList) {
            return;
        }
        this.elements.sessionList.innerHTML = '';
        if (!sessions || !sessions.length) {
            this.elements.sessionList.hidden = true;
            if (this.elements.class) {
                this.elements.class.value = '';
            }
            this.updateStep1NextState();
            return;
        }

        this.elements.sessionList.hidden = false;
        const fullDate = new Intl.DateTimeFormat('en-AU', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            timeZone: 'UTC'
        });
        const heading = document.createElement('p');
        heading.className = 'clubworx-session-list__heading';
        heading.textContent = sessions.length === 1
            ? `Class time on ${fullDate.format(date)}`
            : `Choose a time on ${fullDate.format(date)}`;
        this.elements.sessionList.appendChild(heading);

        const list = document.createElement('div');
        list.className = 'clubworx-session-list__options';
        sessions.forEach((className) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'clubworx-choice-card clubworx-session-card';
            btn.setAttribute('data-class', className);
            const strong = document.createElement('strong');
            strong.textContent = className;
            btn.appendChild(strong);
            btn.addEventListener('click', () => this.chooseSession(className, btn));
            list.appendChild(btn);
        });
        this.elements.sessionList.appendChild(list);

        if (sessions.length === 1) {
            this.chooseSession(sessions[0], list.firstElementChild);
        } else if (this.elements.class && this.elements.class.value) {
            const selectedClass = this.elements.class.value;
            const match = Array.from(list.querySelectorAll('[data-class]')).find(
                (el) => el.getAttribute('data-class') === selectedClass
            );
            if (match) {
                this.chooseSession(selectedClass, match);
            } else {
                this.elements.class.value = '';
                this.updateStep1NextState();
            }
        } else {
            this.updateStep1NextState();
        }
    }

    chooseSession(className, button) {
        if (this.elements.sessionList) {
            this.elements.sessionList.querySelectorAll('.clubworx-session-card').forEach((el) => {
                el.classList.toggle('is-selected', el === button);
                el.setAttribute('aria-selected', el === button ? 'true' : 'false');
            });
        }
        if (this.elements.class) {
            this.elements.class.value = className;
        }
        this.updateStep1NextState();
        this.updateChoiceBlockFocus();
    }

    renderReviewSummary() {
        const locationLabel = this.getSelectedLocationLabel();
        const programLabel = this.getSelectedProgramLabel();
        const className = this.elements.class ? this.elements.class.value : '';
        const day = this.elements.day ? this.elements.day.value : '';
        const dateBit = this.selectedDateKey
            ? new Intl.DateTimeFormat('en-AU', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                timeZone: 'UTC'
            }).format(new Date(`${this.selectedDateKey}T12:00:00Z`))
            : this.capitalizeFirst(day);

        if (this.elements.summaryClass) {
            this.elements.summaryClass.textContent = [locationLabel, programLabel, dateBit, className]
                .filter(Boolean)
                .join(' · ');
        }
        if (this.elements.summaryName) {
            const first = this.elements.firstName ? this.elements.firstName.value.trim() : '';
            const last = this.elements.lastName ? this.elements.lastName.value.trim() : '';
            this.elements.summaryName.textContent = `${first} ${last}`.trim();
        }
        if (this.elements.summaryContact) {
            const email = this.elements.email ? this.elements.email.value.trim() : '';
            const phone = this.elements.phone ? this.elements.phone.value.trim() : '';
            this.elements.summaryContact.textContent = [email, phone].filter(Boolean).join(' · ');
        }
        const goals = this.elements.goals ? this.elements.goals.value.trim() : '';
        if (this.elements.summaryMessageRow) {
            this.elements.summaryMessageRow.hidden = !goals;
        }
        if (this.elements.summaryMessage) {
            this.elements.summaryMessage.textContent = goals;
        }
    }

    getSelectedLocationLabel() {
        if (this.elements.locationSelect && this.elements.locationSelect.selectedOptions.length) {
            const opt = this.elements.locationSelect.selectedOptions[0];
            if (opt && opt.value) {
                return opt.textContent.trim();
            }
        }
        if (this.elements.wrapper) {
            const locked = this.elements.wrapper.getAttribute('data-location-label');
            if (locked) {
                return locked;
            }
        }
        return this.getClubDisplayName();
    }

    getSelectedProgramLabel() {
        const value = this.elements.programInfo ? this.elements.programInfo.value : '';
        const labels = {
            adults: 'Adults',
            teens: 'Teens',
            kids: 'Kids',
            women: 'She Fights Back'
        };
        return labels[value] || value;
    }

    refreshStepUiAfterSchedule() {
        this.weekOffset = 0;
        this.selectedDateKey = '';
        this.syncLocationCardSelection();
        if (this.getAccountSlug()) {
            this.showProgramBlock();
        }
        if (this.elements.programInfo && this.elements.programInfo.value) {
            this.handleProgramInfoChange();
        } else {
            this.hideAgeBlock();
            this.hideDateBlock();
            this.updateStep1NextState();
        }
    }
    
    // Form submission handler
    async handleFormSubmit(e) {
        e.preventDefault();
        
        if (this.isSubmitting) return;
        
        console.log('📝 Form submission started');
        
        // Validate all fields
        if (!this.validateForm()) {
            this.updateFormStatus('Please fix validation errors', 'error');
            return;
        }
        
        this.isSubmitting = true;
        this.updateFormStatus('Processing...', 'processing');
        this.showLoading('Submitting your booking...');
        this.elements.submitBtn.disabled = true;
        
        try {
            // Collect form data
            this.collectFormData();
            
            // Simulate API call (replace with actual submission)
            await this.submitBooking();

            this.showSuccessModal();
            this.updateFormStatus('Booking submitted successfully!');
            
        } catch (error) {
            console.error('❌ Booking submission failed:', error);
            
            // Show more specific error message
            let errorMessage = 'Submission failed. Please try again.';
            if (error.message) {
                const msg = error.message;
                const reason = this.extractServerReason(msg);
                if (msg.includes('Failed to find available events')) {
                    errorMessage = msg.includes(': 404')
                        ? 'No available class matches this selection. Please try a different day or time.'
                        : `We couldn't check the class times just now${reason ? ` (${reason})` : ''}. Please try again shortly.`;
                } else if (msg.includes('Failed to create trial booking')) {
                    if (!reason && /Failed to create trial booking: 50[234]/.test(msg)) {
                        errorMessage = 'The booking service did not respond. Please try again in a moment, or contact us.';
                    } else {
                        errorMessage = `ClubWorx did not accept the booking${reason ? `: ${reason}` : ''}. Please try again or contact us.`;
                    }
                } else if (msg.includes('Failed to create prospect') || msg.includes('contact key')) {
                    errorMessage = `We couldn't save your contact details${reason ? ` (${reason})` : ''}. Please try again or contact us.`;
                } else if (msg.includes('network') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
                    errorMessage = 'Network error. Please check your connection and try again.';
                } else if (msg.includes('ClubWorx')) {
                    errorMessage = 'ClubWorx integration error. Please try again or contact support.';
                } else if (msg.includes('available')) {
                    errorMessage = 'No available classes found. Please try a different day or time.';
                } else {
                    errorMessage = `Error: ${msg}`;
                }
                console.error('Booking error detail:', msg);
            }
            
            this.updateFormStatus(errorMessage, 'error');
            
        } finally {
            this.hideLoading();
            this.isSubmitting = false;
            this.elements.submitBtn.disabled = false;
        }
    }
    
    // Pull a readable reason out of errors shaped like "Failed to ...: 502 - {json}"
    extractServerReason(message) {
        const idx = message.indexOf(' - ');
        if (idx === -1) return '';
        const raw = message.slice(idx + 3).split('. Your booking')[0].trim();
        if (this.looksLikeProxyPage(raw)) return '';
        try {
            const json = JSON.parse(raw);
            let reason = json.error || json.message || '';
            if (typeof reason !== 'string') reason = JSON.stringify(reason);
            if (this.looksLikeProxyPage(reason)) return '';
            if (json.clubworx_error) {
                const ce = json.clubworx_error;
                const detail = typeof ce === 'string' ? ce : (ce.error || ce.message || JSON.stringify(ce));
                const detailText = typeof detail === 'string' ? detail : JSON.stringify(detail);
                if (!this.looksLikeProxyPage(detailText)) {
                    reason += ` [ClubWorx HTTP ${json.clubworx_status || '?'}: ${detailText}]`;
                }
            }
            return reason;
        } catch (e) {
            return '';
        }
    }

    // Cloudflare and other proxies answer with an HTML page or "error code: 502".
    // That text is not a ClubWorx reason and must not be shown in the form.
    looksLikeProxyPage(value) {
        if (typeof value !== 'string' || value === '') return false;
        return /<!doctype|<html|error code:\s*\d+/i.test(value);
    }

    // Collect form data
    collectFormData() {
        // For testing purposes, add timestamp to test emails to prevent duplicates
        let email = this.elements.email.value.trim();
        if (email.includes('test@') || email.includes('example.com')) {
            const timestamp = Date.now().toString().slice(-4);
            email = email.replace('@', `+${timestamp}@`);
            console.log(`🧪 Test email detected - adding timestamp: ${email}`);
        }
        
        this.formData = {
            type: 'trial_class_booking',
            personal: {
                firstName: this.elements.firstName.value.trim(),
                lastName: this.elements.lastName.value.trim(),
                email: email,
                phone: this.elements.phone.value.trim()
            },
            programInfo: {
                interestedIn: this.elements.programInfo.value,
                // Contact method step was removed; booking prospects are ready to book.
                contactPreference: 'book_trial'
            },
            program: {
                group: this.elements.programInfo.value, // Use program info as group
                ageGroup: this.elements.ageGroup.value || null,
                day: this.elements.day.value,
                selectedClass: this.elements.class.value
            },
            preferences: {
                experience: this.elements.experience.value || 'none',
                goals: this.elements.goals.value.trim() || null
            },
            status: 'pending_waiver',
            bookingId: this.generateBookingId(),
            submittedAt: new Date().toISOString()
        };
        
        console.log('📊 Form data collected:', this.formData);
    }
    
    // Generate unique booking ID
    generateBookingId() {
        return 'trial_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    
    // Get display text for contact preference
    getContactPreferenceDisplay(preference) {
        switch(preference) {
            case 'email':
                return 'EMAIL';
            case 'phone':
                return 'PHONE CALL';
            case 'book_trial':
                return 'READY TO BOOK TRIAL CLASS';
            default:
                return preference?.toUpperCase() || 'NOT SPECIFIED';
        }
    }
    
    // Get follow-up notes based on contact preference
    getFollowUpNotes(preference) {
        switch(preference) {
            case 'email':
                return 'Please contact via email as requested by prospect.';
            case 'phone':
                return 'Please contact via phone call as requested by prospect.';
            case 'book_trial':
                return 'PRIORITY: Prospect is ready to book a trial class immediately. Contact ASAP to schedule.';
            default:
                return 'Please contact prospect to discuss trial class options.';
        }
    }
    
    // Collect form data for info-only submission
    collectInfoOnlyFormData() {
        this.formData = {
            type: 'program_info_request',
            personal: {
                firstName: this.elements.firstName.value.trim(),
                lastName: this.elements.lastName.value.trim(),
                email: this.elements.email.value.trim(),
                phone: this.elements.phone.value.trim()
            },
            programInfo: {
                interestedIn: this.elements.programInfo.value,
                contactPreference: 'book_trial'
            },
            preferences: {
                experience: this.elements.experience.value || 'not_specified',
                goals: this.elements.goals.value.trim() || 'Program information requested'
            },
            status: 'info_request',
            submittedAt: new Date().toISOString()
        };
        
        console.log('📊 Info-only form data collected:', this.formData);
    }
    
    // Submit info request to ClubWorx
    async submitInfoOnly() {
        console.log('📧 Submitting program info request to ClubWorx...');
        
        // Get attribution data directly from browser (UTM parameters)
        let source = 'Program Info Request Form';
        let medium = null;
        
        // Get UTM parameters directly from URL
        const urlParams = new URLSearchParams(window.location.search);
        const utmSource = urlParams.get('utm_source');
        const utmMedium = urlParams.get('utm_medium');
        
        // Also check sessionStorage for attribution data (in case URL changed)
        let storedAttribution = null;
        try {
            const stored = sessionStorage.getItem('clubworx_attribution');
            if (stored) {
                storedAttribution = JSON.parse(stored);
            }
        } catch (e) {
            console.warn('Could not parse stored attribution data');
        }
        
        // Use UTM source/medium from URL or stored attribution
        if (utmSource) {
            source = utmSource;
        } else if (storedAttribution && storedAttribution.utm_source) {
            source = storedAttribution.utm_source;
        }
        
        if (utmMedium) {
            medium = utmMedium;
        } else if (storedAttribution && storedAttribution.utm_medium) {
            medium = storedAttribution.utm_medium;
        }
        
        // Fallback to referrer-based source if no UTM
        if (source === 'Program Info Request Form' && document.referrer) {
            try {
                const referrerDomain = new URL(document.referrer).hostname.replace('www.', '');
                source = referrerDomain;
            } catch (e) {
                // Invalid referrer URL
            }
        }
        
        console.log('📊 Browser attribution - source:', source, 'medium:', medium);
        
        const prospectData = {
            first_name: this.formData.personal.firstName,
            last_name: this.formData.personal.lastName,
            email: this.formData.personal.email,
            phone: this.formData.personal.phone,
            source: source,
            medium: medium,
            status: 'Initial Contact',
            programInterest: this.formData.programInfo.interestedIn,
            contactPreference: this.getContactPreferenceDisplay(this.formData.programInfo.contactPreference),
            notes: `=== PROGRAM INFORMATION REQUEST ===\nPreferred Contact Method: ${this.getContactPreferenceDisplay(this.formData.programInfo.contactPreference)}\nProgram Interest: ${this.formData.programInfo.interestedIn}\n\n=== FOLLOW-UP NOTES ===\n${this.getFollowUpNotes(this.formData.programInfo.contactPreference)}\n\nNOTE: This is an information request only, not a trial class booking.`
        };
        
        console.log('📝 Creating info request prospect:', prospectData);
        const prospect = await this.createProspectInClubWorx(prospectData);
        const contactKey = prospect.data.contact_key || prospect.data.id;
        
        // Track attribution data for this info request
        if (this.attributionTracker) {
            await this.attributionTracker.trackFormSubmission(contactKey, {
                programInfo: this.formData.programInfo.interestedIn,
                contactPreference: this.formData.programInfo.contactPreference,
                bookingCompleted: false
            });
        }
        
        console.log('✅ Program info request submitted successfully');
        return prospect;
    }
    
    // Track GA4 info submission
    // GA4 automatically uses beacon transport when needed
    trackGA4InfoSubmission() {
        this.pushOrGtagEvent('contact_us_no_trial', {
            event_category: 'form',
            event_label: 'program_info_step',
            value: 1
        });
    }
    
    // Show info submission success modal
    showInfoSubmissionSuccess() {
        this.elements.modalTitle.textContent = 'Information Submitted!';
        this.elements.modalMessage.textContent = `Thank you for your interest in our ${this.formData.programInfo.interestedIn} program!\n\nWe'll contact you via ${this.formData.programInfo.contactPreference} within 24 hours with program information and answers to any questions you may have.`;
        this.elements.modal.style.display = 'flex';
        
        // Hide calendar button for info requests
        this.elements.addToCalendar.style.display = 'none';
        
        // Update OK button text
        this.elements.modalOk.textContent = 'Close';
        
        console.log('✅ Info submission success modal displayed');
    }
    
    // Submit booking to ClubWorx via API
    async submitBooking() {
        console.log('🚀 Submitting trial booking to ClubWorx...');
        
        // Get UTM parameters once at the start of the function
        const urlParams = new URLSearchParams(window.location.search);
        const utmSource = urlParams.get('utm_source');
        const utmMedium = urlParams.get('utm_medium');
        
        // Also check sessionStorage for attribution data (in case URL changed)
        let storedAttribution = null;
        try {
            const stored = sessionStorage.getItem('clubworx_attribution');
            if (stored) {
                storedAttribution = JSON.parse(stored);
            }
        } catch (e) {
            console.warn('Could not parse stored attribution data');
        }
        
        // Helper function to get attribution source/medium
        const getAttributionData = (defaultSource) => {
            let source = defaultSource;
            let medium = null;
            
            // Use UTM source/medium from URL or stored attribution
            if (utmSource) {
                source = utmSource;
            } else if (storedAttribution && storedAttribution.utm_source) {
                source = storedAttribution.utm_source;
            }
            
            if (utmMedium) {
                medium = utmMedium;
            } else if (storedAttribution && storedAttribution.utm_medium) {
                medium = storedAttribution.utm_medium;
            }
            
            // Fallback to referrer-based source if no UTM
            if (source === defaultSource && document.referrer) {
                try {
                    const referrerDomain = new URL(document.referrer).hostname.replace('www.', '');
                    source = referrerDomain;
                } catch (e) {
                    // Invalid referrer URL
                }
            }
            
            return { source, medium };
        };
        
        try {
            // Get attribution data for prospect creation
            const prospectAttribution = getAttributionData('Trial Class Booking Form');
            let source = prospectAttribution.source;
            let medium = prospectAttribution.medium;
            
            console.log('📊 Browser attribution - source:', source, 'medium:', medium);
            
            // Step 1: Create prospect in ClubWorx
            const prospectData = {
                first_name: this.formData.personal.firstName,
                last_name: this.formData.personal.lastName,
                email: this.formData.personal.email,
                phone: this.formData.personal.phone,
                source: source,
                medium: medium,
                status: 'Initial Contact',
                programInterest: this.formData.programInfo.interestedIn,
                contactPreference: this.getContactPreferenceDisplay(this.formData.programInfo.contactPreference),
                classDetails: {
                    ageGroup: this.formData.program.ageGroup,
                    day: this.formData.program.day,
                    class: this.formData.program.selectedClass,
                    bookingStatus: 'Pending'
                },
                preferences: {
                    experience: this.formData.preferences.experience,
                    goals: this.formData.preferences.goals || 'Not specified'
                },
                notes: `=== CONTACT INFORMATION ===\nPreferred Contact Method: ${this.getContactPreferenceDisplay(this.formData.programInfo.contactPreference)}\nProgram Interest: ${this.formData.programInfo.interestedIn}\n\n=== TRIAL CLASS DETAILS ===\nSelected Class: ${this.formData.program.selectedClass}\nMartial Arts Experience: ${this.formData.preferences.experience}\nTraining Goals: ${this.formData.preferences.goals || 'Not specified'}\n\n=== FOLLOW-UP NOTES ===\n${this.getFollowUpNotes(this.formData.programInfo.contactPreference)}`
            };
            
            console.log('📝 Creating prospect:', prospectData);
            let prospect, contactKey;
            
            try {
                prospect = await this.createProspectInClubWorx(prospectData);
                console.log('📊 Prospect response:', prospect);
                
                // Handle different possible response structures from ClubWorx
                contactKey = null;
                console.log('🔍 Extracting contact key from prospect response:', prospect);
                
                // Check direct properties first (most common structure)
                if (prospect.contact_key) {
                    contactKey = prospect.contact_key;
                    console.log('✅ Found contact_key directly:', contactKey);
                } else if (prospect.id) {
                    contactKey = prospect.id;
                    console.log('✅ Found id directly:', contactKey);
                } else if (prospect.contact_id) {
                    contactKey = prospect.contact_id;
                    console.log('✅ Found contact_id directly:', contactKey);
                } else if (prospect.data && prospect.data.contact_key) {
                    contactKey = prospect.data.contact_key;
                    console.log('✅ Found contact_key in data:', contactKey);
                } else if (prospect.data && prospect.data.id) {
                    contactKey = prospect.data.id;
                    console.log('✅ Found id in data:', contactKey);
                } else if (prospect.data && prospect.data.contact_id) {
                    contactKey = prospect.data.contact_id;
                    console.log('✅ Found contact_id in data:', contactKey);
                }
                
                console.log('🔑 Final contactKey value:', contactKey);
                
                if (!contactKey) {
                    console.error('❌ No contact key found in prospect response:', prospect);
                    throw new Error('Failed to get contact key from ClubWorx response');
                }
                
            } catch (prospectError) {
                console.error('❌ Prospect creation failed:', prospectError);
                // A made-up contact key is always rejected by ClubWorx when booking,
                // so stop here and show the real reason.
                const reason = prospectError && prospectError.message ? prospectError.message : 'unknown error';
                throw new Error(reason.startsWith('Failed to create prospect') ? reason : `Failed to create prospect: ${reason}`);
            }
            
            console.log('📞 Contact created with key:', contactKey);
            
            // Safety check for contactKey
            if (!contactKey) {
                console.error('❌ ContactKey is undefined or null after prospect creation');
                throw new Error('Failed to obtain contact key for booking');
            }
            
            // Track attribution data for this lead
            if (this.attributionTracker) {
                await this.attributionTracker.trackFormSubmission(contactKey, {
                    programInfo: this.formData.programInfo.interestedIn,
                    contactPreference: this.formData.programInfo.contactPreference,
                    bookingCompleted: true
                });
            }
            
            // Step 2: Find next available event for the selected class
            console.log('🔍 Finding next available event...');
            const eventData = await this.findNextAvailableEvent({
                group: this.formData.program.group,
                ageGroup: this.formData.program.ageGroup,
                day: this.formData.program.day,
                selectedClass: this.formData.program.selectedClass
            });
            
            console.log('📋 Event data received:', eventData);
            const eventId = eventData.event.event_id;
            console.log(`📅 Found next available class: ${eventData.event.event_name} on ${eventData.event.event_start_at}`);
            console.log('🆔 Event ID extracted:', eventId);
            
            // Step 3: Create trial booking for the selected class
            // Final safety check before creating booking data
            if (!contactKey) {
                console.error('❌ ContactKey is still undefined before booking creation');
                throw new Error('Contact key is required for booking creation');
            }
            
            // Get attribution data for booking (reuse same data)
            const bookingAttribution = getAttributionData('Trial Class Booking Form');
            const bookingSource = bookingAttribution.source;
            const bookingMedium = bookingAttribution.medium;
            
            console.log('📊 Browser attribution for booking - source:', bookingSource, 'medium:', bookingMedium);
            
            const bookingData = {
                contact_key: contactKey,
                event_id: eventId,
                source: bookingSource,
                medium: bookingMedium,
                // Include full form data for email notifications
                personal: this.formData.personal,
                programInfo: this.formData.programInfo,
                program: this.formData.program,
                preferences: this.formData.preferences,
                status: this.formData.status,
                bookingId: this.formData.bookingId,
                submittedAt: this.formData.submittedAt
            };
            
            console.log('📝 Booking data being sent:', bookingData);
            console.log('🔍 Validation - contactKey:', contactKey, '| eventId:', eventId);
            
            console.log('🥋 Creating trial booking:', bookingData);
            const booking = await this.createTrialBookingInClubWorx(bookingData);
            console.log('📊 Booking response:', booking);
            
            // Handle different possible booking response structures
            let bookingId = null;
            if (booking.booking_id) {
                bookingId = booking.booking_id;
            } else if (booking.data && booking.data.booking_id) {
                bookingId = booking.data.booking_id;
            } else if (booking.id) {
                bookingId = booking.id;
            }
            
            if (!bookingId) {
                console.warn('⚠️ No booking ID found in response, using fallback');
                bookingId = `booking_${Date.now()}`;
            }
            
            // Use booking response data which includes location_name and instructor_name
            // Fall back to event data if booking response doesn't have these fields
            const eventDetails = {
                ...eventData.event, // Basic event info from events endpoint
                ...booking, // Override with booking response data (includes location_name, instructor_name)
                event_id: eventId, // Ensure event_id is preserved
                event_name: eventData.event.event_name, // Ensure event_name is preserved
                event_start_at: eventData.event.event_start_at, // Ensure event_start_at is preserved
                event_end_at: eventData.event.event_end_at // Ensure event_end_at is preserved
            };
            
            // Store in localStorage as backup
            try {
                const bookings = JSON.parse(localStorage.getItem('trialBookings') || '[]');
                
                this.formData.clubworx = {
                    contactKey: contactKey,
                    bookingId: bookingId,
                    eventId: eventId,
                    eventDetails: eventDetails,
                    status: 'success',
                    bookingData: booking
                };
                bookings.push(this.formData);
                localStorage.setItem('trialBookings', JSON.stringify(bookings));
            } catch (e) {
                console.warn('Failed to save to localStorage:', e);
            }
            
            console.log('✅ Trial booking completed successfully in ClubWorx');
            return { 
                success: true, 
                contactKey: contactKey,
                bookingId: bookingId,
                eventId: eventId,
                eventDetails: eventDetails
            };
            
        } catch (error) {
            console.error('❌ ClubWorx booking failed:', error.message);
            
            // Store failed attempt in localStorage for manual processing
            try {
                const failedBookings = JSON.parse(localStorage.getItem('failedTrialBookings') || '[]');
                this.formData.error = error.message;
                this.formData.timestamp = new Date().toISOString();
                failedBookings.push(this.formData);
                localStorage.setItem('failedTrialBookings', JSON.stringify(failedBookings));
            } catch (e) {
                console.warn('Failed to save failed booking:', e);
            }
            
            throw new Error(`ClubWorx integration failed: ${error.message}. Your booking has been saved for manual processing.`);
        }
    }
    
    // Create prospect in ClubWorx via API call to backend
    async createProspectInClubWorx(prospectData) {
        console.log('🌐 Calling /api/prospects with:', prospectData);
        console.log('🔗 API URL:', `${this.baseUrl}prospects`);
        
        try {
            const response = await fetch(`${this.baseUrl}prospects`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'X-WP-Nonce': this.restNonce
                },
                body: JSON.stringify(this.withAccountPayload(prospectData))
            });
            
            console.log('📊 Prospects API response status:', response.status);
            console.log('📊 Response headers:', Object.fromEntries(response.headers.entries()));
            
            if (!response.ok) {
                const errorData = await response.text();
                console.error('❌ Prospects API error:', errorData);
                throw new Error(`Failed to create prospect: ${response.status} - ${errorData}`);
            }
            
            const result = await response.json();
            console.log('✅ Prospect created:', result);
            
            // Validate the result structure
            if (!result) {
                console.error('❌ Prospect response is null or undefined');
                throw new Error('ClubWorx returned null/undefined response');
            }
            
            return result;
            
        } catch (error) {
            console.error('❌ Network or parsing error in createProspectInClubWorx:', error);
            throw error;
        }
    }
    
    // Find next available event based on form selection
    async findNextAvailableEvent(selectionData) {
        console.log('🌐 Calling /api/events with:', selectionData);
        
        const response = await fetch(`${this.baseUrl}events-simple`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-WP-Nonce': this.restNonce
            },
            body: JSON.stringify(this.withAccountPayload(selectionData))
        });
        
        console.log('📊 Events API response status:', response.status);
        
        if (!response.ok) {
            const errorData = await response.text();
            console.error('❌ Events API error:', errorData);
            throw new Error(`Failed to find available events: ${response.status} - ${errorData}`);
        }
        
        const result = await response.json();
        console.log('✅ Available event found:', result);
        return result;
    }
    
    // Create trial booking in ClubWorx via API call to backend
    async createTrialBookingInClubWorx(bookingData) {
        console.log('🌐 Calling /api/bookings with:', bookingData);
        
        const response = await fetch(`${this.baseUrl}trial-booking`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-WP-Nonce': this.restNonce
            },
            body: JSON.stringify(this.withAccountPayload(bookingData))
        });
        
        console.log('📊 Bookings API response status:', response.status);
        
        if (!response.ok) {
            const errorData = await response.text();
            console.error('❌ Bookings API error:', errorData);
            throw new Error(`Failed to create trial booking: ${response.status} - ${errorData}`);
        }
        
        const result = await response.json();
        
        if (result.existing_booking) {
            console.log('⚠️ Duplicate booking detected - continuing with existing booking');
            console.log('📋 Existing booking info:', result);
            return {
                booking_id: `existing_${result.contact_key}_${result.event_id}`,
                message: result.message,
                duplicate: true
            };
        }
        
        console.log('✅ Booking created:', result);
        return result;
    }
    
    // Validate entire form
    validateForm() {
        let isValid = true;
        let errorFields = [];
        let firstErrorField = null;

        if (this.isMasterForm() && !this.getAccountSlug()) {
            isValid = false;
            errorFields.push('Location');
            if (this.elements.locationSelect) {
                firstErrorField = this.elements.locationSelect;
                this.elements.locationSelect.classList.add('error');
            }
        }
        
        Object.keys(this.validationRules).forEach(fieldName => {
            if (!this.validateField(fieldName)) {
                isValid = false;
                errorFields.push(this.getFieldLabel(fieldName));
                if (!firstErrorField) {
                    firstErrorField = this.elements[fieldName];
                }
            }
        });
        
        // Show summary of errors if validation fails
        if (!isValid) {
            const errorCount = errorFields.length;
            let errorMessage = '';
            
            if (errorCount === 1) {
                errorMessage = `Please fix the error in: ${errorFields[0]}`;
            } else if (errorCount === 2) {
                errorMessage = `Please fix the errors in: ${errorFields[0]} and ${errorFields[1]}`;
            } else {
                errorMessage = `Please fix the errors in: ${errorFields.slice(0, -1).join(', ')}, and ${errorFields[errorFields.length - 1]}`;
            }
            
            this.updateFormStatus(errorMessage, 'error');
            
            // Scroll to first error field and focus it
            if (firstErrorField) {
                firstErrorField.scrollIntoView({ behavior: 'smooth', block: 'center' });
                setTimeout(() => firstErrorField.focus(), 300);
            }
        }
        
        return isValid;
    }
    
    // Validate individual field
    validateField(fieldName) {
        const element = this.elements[fieldName];
        const rules = this.validationRules[fieldName];
        const value = element.type === 'checkbox' ? element.checked : element.value.trim();
        
        // Clear previous errors
        this.clearFieldError(fieldName);
        
        // Get user-friendly field name
        const fieldLabel = this.getFieldLabel(fieldName);
        
        // Required validation
        if (rules.required && (!value || value === '')) {
            this.showFieldError(fieldName, `${fieldLabel} is required`);
            return false;
        }
        
        // Pattern validation with specific error messages
        if (value && rules.pattern && !rules.pattern.test(value)) {
            let errorMessage = this.getPatternErrorMessage(fieldName, value);
            this.showFieldError(fieldName, errorMessage);
            return false;
        }
        
        // Minimum length validation
        if (value && rules.minLength && value.length < rules.minLength) {
            this.showFieldError(fieldName, `${fieldLabel} must be at least ${rules.minLength} characters long`);
            return false;
        }
        
        return true;
    }
    
    // Get user-friendly field names
    getFieldLabel(fieldName) {
        const fieldLabels = {
            firstName: 'First Name',
            lastName: 'Last Name', 
            email: 'Email Address',
            phone: 'Phone Number',
            programInfo: 'Program Information',
            contactPreference: 'Contact Preference',
            ageGroup: 'Age Group',
            day: 'Day',
            class: 'Class'
        };
        return fieldLabels[fieldName] || fieldName;
    }
    
    // Get specific error messages for pattern validation
    getPatternErrorMessage(fieldName, value) {
        switch(fieldName) {
            case 'email':
                if (!value.includes('@')) {
                    return 'Email Address must contain an @ symbol';
                } else if (!value.includes('.')) {
                    return 'Email Address must contain a domain (e.g., gmail.com)';
                } else {
                    return 'Please enter a valid email address (e.g., name@example.com)';
                }
                
            case 'phone':
                // Remove spaces for validation
                const cleanValue = value.replace(/\s/g, '');
                
                if (cleanValue.length < 10) {
                    return 'Phone Number must be at least 10 digits (e.g., 0422 123 456)';
                } else if (!cleanValue.match(/^0/) && !cleanValue.match(/^\+/)) {
                    return 'Phone Number should start with 0 for Australian numbers or + for international';
                } else if (cleanValue.match(/^0/) && cleanValue.length !== 10) {
                    return 'Australian phone numbers should be 10 digits (e.g., 0422 123 456)';
                } else if (cleanValue.match(/^\+/) && cleanValue.length < 11) {
                    return 'International phone numbers should include country code (e.g., +61 422 123 456)';
                } else {
                    return 'Please enter a valid phone number (e.g., 0422 123 456 or +61 422 123 456)';
                }
                
            default:
                return `Please enter a valid ${this.getFieldLabel(fieldName)}`;
        }
    }
    
    // Show field error
    showFieldError(fieldName, message) {
        const element = this.elements[fieldName];
        element.classList.add('error');
        
        // Remove existing error message
        const existingError = element.parentNode.querySelector('.field-error');
        if (existingError) existingError.remove();
        
        // Add error message
        const errorElement = document.createElement('div');
        errorElement.className = 'field-error';
        errorElement.style.color = 'var(--danger-color)';
        errorElement.style.fontSize = '0.75rem';
        errorElement.style.marginTop = '0.25rem';
        errorElement.textContent = message;
        element.parentNode.appendChild(errorElement);
    }
    
    // Clear field error
    clearFieldError(fieldName) {
        const element = this.elements[fieldName];
        element.classList.remove('error');
        
        const errorElement = element.parentNode.querySelector('.field-error');
        if (errorElement) errorElement.remove();
    }
    
    // Handle submit without booking
    async handleSubmitWithoutBooking() {
        console.log('📧 Submit without booking clicked');
        
        if (this.isSubmitting) return;
        
        // Validate only the required fields for info submission
        const requiredFields = ['firstName', 'lastName', 'email', 'phone', 'programInfo'];
        let isValid = true;
        let errorFields = [];
        
        if (this.isMasterForm() && !this.getAccountSlug()) {
            isValid = false;
            errorFields.push('Location');
            if (this.elements.locationSelect) {
                this.elements.locationSelect.classList.add('error');
            }
        }

        requiredFields.forEach(fieldName => {
            if (!this.validateField(fieldName)) {
                isValid = false;
                errorFields.push(this.getFieldLabel(fieldName));
            }
        });
        
        if (!isValid) {
            const errorMessage = errorFields.length === 1 
                ? `Please fix the error in: ${errorFields[0]}`
                : `Please fix the errors in: ${errorFields.slice(0, -1).join(', ')}, and ${errorFields[errorFields.length - 1]}`;
            
            this.updateFormStatus(errorMessage, 'error');
            return;
        }
        
        this.isSubmitting = true;
        this.updateFormStatus('Submitting your information...', 'processing');
        this.showLoading('Sending your information...');
        this.elements.submitWithoutBooking.disabled = true;
        
        try {
            // Collect minimal form data for info request
            this.collectInfoOnlyFormData();
            
            // Submit to ClubWorx as prospect only (no booking)
            await this.submitInfoOnly();

            // Track info submission in GA4 as backup
            this.trackGA4InfoSubmission();

            // Show success message
            this.showInfoSubmissionSuccess();
            this.updateFormStatus('Information submitted successfully!');
            
        } catch (error) {
            console.error('❌ Info submission failed:', error);
            this.updateFormStatus('Submission failed. Please try again.', 'error');
            
        } finally {
            this.hideLoading();
            this.isSubmitting = false;
            this.elements.submitWithoutBooking.disabled = false;
        }
    }
    
    async handleLocationChange() {
        const slug = this.elements.locationSelect ? this.elements.locationSelect.value : '';
        console.log('📍 Location changed to:', slug || '(none)');

        this.setActiveLocation(slug);
        this.resetBookingFields();
        this.syncLocationCardSelection();

        if (!slug) {
            this.schedule = null;
            this.scheduleLoaded = false;
            this.hideProgramCascade();
            this.updateFormStatus('Select a location to continue', 'processing');
            return;
        }

        try {
            await this.loadScheduleData();
            if (this.scheduleLoaded) {
                this.updateFormStatus('', 'ready');
            }
            this.showProgramBlock();
            this.hideAgeBlock();
            this.hideDateBlock();
            this.applyLockedProgram();
            this.updateStep1NextState();
        } catch (error) {
            console.error('❌ Failed to load schedule for location:', error);
            this.updateFormStatus('Failed to load schedule for this location', 'error');
        }
    }

    resetBookingFields() {
        const locked = this.getLockedProgram();
        const fields = ['programInfo', 'ageGroup', 'day', 'class'];
        fields.forEach((fieldName) => {
            const el = this.elements[fieldName];
            if (el) {
                if (fieldName === 'programInfo' && locked) {
                    el.value = locked;
                } else {
                    el.value = '';
                }
            }
            this.clearFieldError(fieldName);
        });

        const hide = [
            'ageGroupContainer',
            'dayContainer',
            'classContainer'
        ];
        hide.forEach((key) => {
            if (this.elements[key]) {
                this.elements[key].style.display = 'none';
            }
        });

        this.weekOffset = 0;
        this.selectedDateKey = '';
        if (this.elements.programCards && !locked) {
            this.setChoiceSelected(this.elements.programCards, null);
        }
        this.hideAgeBlock();
        this.hideDateBlock();
        this.updateStep1NextState();
    }

    // Handle program info selection change
    handleProgramInfoChange() {
        console.log('🚀 handleProgramInfoChange called');
        const programInfo = this.elements.programInfo.value;
        console.log('📊 Selected program info:', programInfo);

        // The booking section is always visible; the program picker is its first step.
        if (programInfo) {
            this.setupBookingSection(programInfo);
        } else {
            this.resetBookingSection();
        }

        console.log('🔄 Program info changed to:', programInfo);
    }
    
    // Set up booking section based on program selection
    setupBookingSection(programInfo) {
        console.log('🎯 Setting up booking section for:', programInfo);
        
        // Reset dependent dropdowns
        this.elements.ageGroup.value = '';
        this.resetDropdown(this.elements.day);
        this.resetDropdown(this.elements.class);
        this.weekOffset = 0;
        this.selectedDateKey = '';
        this.hideDateBlock();
        this.updateStep1NextState();
        
        // Hide containers initially
        this.hideContainer(this.elements.dayContainer);
        this.hideContainer(this.elements.classContainer);
        
        // Set up age group based on program selection
        if (programInfo === 'kids' || programInfo === 'teens' || programInfo === 'adults') {
            console.log(`🎯 ${programInfo} selected - showing age group options`);
            this.populateAgeGroupOptions(programInfo);
            this.showContainer(this.elements.ageGroupContainer);
            this.elements.ageGroup.required = true;
        } else if (programInfo === 'women') {
            console.log('👩 Women selected - skipping to day selection');
            this.hideContainer(this.elements.ageGroupContainer);
            this.hideAgeBlock();
            this.elements.ageGroup.required = false;
            // For women, skip to day selection
            this.populateDays('women');
            this.showContainer(this.elements.dayContainer);
            this.elements.day.required = true;
        }
        
        console.log('🔄 Booking section set up for:', programInfo);
    }
    
    // Reset booking section
    resetBookingSection() {
        console.log('🔄 Resetting booking section');
        
        // Reset all dropdowns
        this.elements.ageGroup.value = '';
        this.resetDropdown(this.elements.day);
        this.resetDropdown(this.elements.class);
        
        // Hide all containers
        this.hideContainer(this.elements.ageGroupContainer);
        this.hideContainer(this.elements.dayContainer);
        this.hideContainer(this.elements.classContainer);
        this.hideAgeBlock();
        this.hideDateBlock();
        this.updateStep1NextState();
        
        // Reset requirements
        this.elements.ageGroup.required = false;
        this.elements.day.required = false;
        this.elements.class.required = false;
    }
    
    // Populate age group dropdown options based on selected group
    populateAgeGroupOptions(group) {
        const ageGroupDropdown = this.elements.ageGroup;
        const ageGroupLabel = this.elements.ageGroupLabel;
        
        // Clear existing options
        ageGroupDropdown.innerHTML = '<option value="">Select...</option>';
        
        if (this.ageGroupOptions[group]) {
            // Update label based on group
            if (ageGroupLabel) {
                if (group === 'kids') {
                    ageGroupLabel.textContent = 'Age group';
                } else if (group === 'teens') {
                    ageGroupLabel.textContent = 'Age group';
                } else if (group === 'adults') {
                    ageGroupLabel.textContent = 'Select your class';
                }
            }
            
            // Add options for the selected group
            this.ageGroupOptions[group].forEach(option => {
                const optionElement = document.createElement('option');
                optionElement.value = option.value;
                optionElement.textContent = option.text;
                ageGroupDropdown.appendChild(optionElement);
            });

            this.renderAgeCards(group);
            
            // Single option (e.g. Adults → General): auto-select and load days.
            if (this.ageGroupOptions[group].length === 1) {
                ageGroupDropdown.value = this.ageGroupOptions[group][0].value;
                this.handleAgeGroupChange();
            }
            
            console.log(`📊 Age group options populated for ${group}:`, this.ageGroupOptions[group]);
        }
    }
    
    // Handle age group selection change
    handleAgeGroupChange() {
        console.log('🚀 handleAgeGroupChange called');
        const group = this.elements.programInfo.value; // Use program info instead of group
        const ageGroup = this.elements.ageGroup.value;
        
        console.log('🔄 Age group changed to:', ageGroup, 'for group:', group);
        
        // Reset dependent dropdowns first
        this.resetDropdown(this.elements.day);
        this.resetDropdown(this.elements.class);
        this.hideContainer(this.elements.dayContainer);
        this.hideContainer(this.elements.classContainer);
        
        if ((group === 'kids' || group === 'adults') && ageGroup) {
            console.log('📊 Schedule for', group, ageGroup, ':', this.schedule[group][ageGroup]);
            this.populateDays(group, ageGroup);
        } else if (group === 'teens' && ageGroup) {
            // Teens logic: under13 follows kids schedule, over13 follows adults schedule
            if (ageGroup === 'under13') {
                console.log('📊 Teens under 13 - using kids schedule');
                // Use kids schedule but maintain teens group identity
                this.populateTeensDays('kids');
            } else if (ageGroup === 'over13') {
                console.log('📊 Teens over 13 - using adults general/foundations schedule');
                // Use adults schedule but maintain teens group identity
                this.populateTeensDays('adults');
            }
        }
    }
    
    // Handle day selection change
    handleDayChange() {
        const group = this.elements.programInfo.value; // Use program info instead of group
        const ageGroup = this.elements.ageGroup.value;
        const day = this.elements.day.value;
        
        if (day) {
            this.populateClasses(group, ageGroup, day);
        }
        
        console.log('🔄 Day changed to:', day);
    }
    
    // Populate days for teens using kids or adults schedule
    populateTeensDays(targetGroup) {
        const dayDropdown = this.elements.day;
        const ageGroup = this.elements.ageGroup.value;
        this.resetDropdown(dayDropdown);
        
        let availableDays = [];
        
        // Build day list from classes that actually match teens age rules.
        const allDays = new Set();
        // Check dedicated teens bucket first (populated by PHP categorisation fix).
        if (this.schedule && this.schedule.teens) {
            Object.keys(this.schedule.teens).forEach(day => allDays.add(day));
        }
        if (this.schedule && this.schedule.kids) {
            Object.keys(this.schedule.kids).forEach(kidsAgeGroup => {
                Object.keys(this.schedule.kids[kidsAgeGroup] || {}).forEach(day => allDays.add(day));
            });
        }
        if (this.schedule && this.schedule.adults) {
            Object.keys(this.schedule.adults).forEach(adultAgeGroup => {
                Object.keys(this.schedule.adults[adultAgeGroup] || {}).forEach(day => allDays.add(day));
            });
        }
        
        availableDays = Array.from(allDays).filter(day => {
            const matches = this.getTeensClassesForDay(ageGroup, day);
            return matches.length > 0;
        });
        
        // Sort days in proper week order (Monday first)
        const dayOrder = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
        availableDays.sort((a, b) => {
            return dayOrder.indexOf(a.toLowerCase()) - dayOrder.indexOf(b.toLowerCase());
        });
        
        // Add day options in correct order
        availableDays.forEach(day => {
            const option = document.createElement('option');
            option.value = day;
            option.textContent = this.capitalizeFirst(day);
            dayDropdown.appendChild(option);
        });
        
        if (availableDays.length > 0) {
            this.showContainer(this.elements.dayContainer);
            this.elements.day.required = true;
        }

        this.renderWeekStrip();
        
        console.log('📅 Teens days populated from', targetGroup, 'schedule:', availableDays);
    }
    
    // Populate days dropdown based on group and age group
    populateDays(group, ageGroup = null) {
        const dayDropdown = this.elements.day;
        this.resetDropdown(dayDropdown);
        
        // Check if schedule data is loaded
        if (!this.scheduleLoaded || !this.schedule) {
            console.warn('⚠️ Schedule data not loaded yet');
            this.updateFormStatus('Schedule data not available. Please refresh the page.', 'error');
            this.hideDateBlock();
            return;
        }
        
        let availableDays = [];
        
        if (group === 'kids' && ageGroup) {
            // Days must include adults/women buckets — kid-labelled classes can live there.
            availableDays = Array.from(this.collectScheduleDayKeys()).filter(dayKey => {
                const classes = this.getKidsClassesForDay(dayKey);
                return this.filterKidsClassesByBracket(classes, ageGroup).length > 0;
            });
        } else if (group === 'adults' && ageGroup) {
            availableDays = this.getAdultScheduleDays();
        } else if (group === 'women') {
            availableDays = Array.from(this.collectScheduleDayKeys()).filter(dayKey => {
                return this.getWomenClassesForDay(dayKey).length > 0;
            });
        }
        
        console.log(`📅 Day selection initiated:`, group, ageGroup, 'Available days:', availableDays);
        
        // Sort days in proper week order (Monday first)
        const dayOrder = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
        availableDays.sort((a, b) => {
            return dayOrder.indexOf(a.toLowerCase()) - dayOrder.indexOf(b.toLowerCase());
        });
        
        // Add day options in correct order
        availableDays.forEach(day => {
            const option = document.createElement('option');
            option.value = day;
            option.textContent = this.capitalizeFirst(day);
            dayDropdown.appendChild(option);
        });
        
        if (availableDays.length > 0) {
            this.showContainer(this.elements.dayContainer);
            this.elements.day.required = true;
            console.log('✅ Days populated successfully:', availableDays);
            this.updateFormStatus('', 'ready');
        } else {
            console.warn('⚠️ No available days found for:', group, ageGroup);
            this.updateFormStatus(this.formatNoClassesMessage(group, ageGroup, null), 'error');
        }

        this.renderWeekStrip();
    }
    
    /**
     * Human-readable “no classes” message (avoids raw keys like under6).
     */
    formatNoClassesMessage(group, ageGroup, day) {
        const agePretty = {
            under6: '5–7 years',
            over6: '8–12 years',
            under13: 'Under 13 years',
            over13: 'Over 13 years',
            general: 'General'
        };
        const ag = agePretty[ageGroup] || ageGroup || '';
        const dayBit = day ? ` on ${day}` : '';
        if (group === 'kids') {
            return `No classes available for Kids (${ag})${dayBit}.`;
        }
        if (group === 'teens') {
            return `No classes available for Teens (${ag})${dayBit}.`;
        }
        if (group === 'adults') {
            if (this.hasBookableList() && this.getAdultScheduleDays().length === 0) {
                return 'No free trial class is available to book online at this location. Please contact the club.';
            }
            if (!this.scheduleHasAnyClasses()) {
                return 'No schedule data for this location. Check ClubWorx API settings for this page.';
            }
            return `No adult trial classes available${dayBit}.`;
        }
        if (group === 'women') {
            if (this.hasBookableList()) {
                const womenDays = Array.from(this.collectScheduleDayKeys()).filter(dayKey => this.getWomenClassesForDay(dayKey).length > 0);
                if (womenDays.length === 0) {
                    return 'No free trial class is available to book online for Women at this location. Please contact the club.';
                }
            }
            return `No women's trial classes available${dayBit}.`;
        }
        return `No classes available for ${group} ${ag}${dayBit}.`;
    }
    
    // Populate classes dropdown based on selections
    populateClasses(group, ageGroup, day) {
        const classDropdown = this.elements.class;
        this.resetDropdown(classDropdown);
        
        // Check if schedule data is loaded
        if (!this.scheduleLoaded || !this.schedule) {
            console.warn('⚠️ Schedule data not loaded yet');
            this.updateFormStatus('Schedule data not available. Please refresh the page.', 'error');
            return;
        }
        
        let availableClasses = [];
        
        if (group === 'kids') {
            const kidsClasses = this.getKidsClassesForDay(day);
            availableClasses = this.filterKidsClassesByBracket(kidsClasses, ageGroup);
        } else if (group === 'teens') {
            availableClasses = this.getTeensClassesForDay(ageGroup, day);
        } else if (group === 'adults' && ageGroup) {
            availableClasses = this.getAdultClassesForDay(day);
        } else if (group === 'women') {
            availableClasses = this.getWomenClassesForDay(day);
        }
        
        console.log('🥋 Class selection for', group, ageGroup, day, '- Available classes:', availableClasses);
        
        // Remove duplicates and sort by time
        availableClasses = [...new Set(availableClasses)].sort(this.compareClassTimes);
        
        // Add class options
        availableClasses.forEach(className => {
            const option = document.createElement('option');
            option.value = className;
            option.textContent = className;
            classDropdown.appendChild(option);
        });
        
        if (availableClasses.length > 0) {
            this.showContainer(this.elements.classContainer);
            this.elements.class.required = true;
            console.log('✅ Classes populated successfully:', availableClasses);
            this.updateFormStatus('', 'ready');
        } else {
            console.warn('⚠️ No available classes found for:', group, ageGroup, day);
            this.updateFormStatus(this.formatNoClassesMessage(group, ageGroup, day), 'error');
        }
    }
    
    /**
     * All weekday keys that appear anywhere in the schedule (kids, adults, women).
     * Needed because kid classes may be stored under adults buckets in API data.
     *
     * @return Set<string>
     */
    collectScheduleDayKeys() {
        const days = new Set();
        const kidsSchedule = this.schedule && this.schedule.kids ? this.schedule.kids : {};
        Object.keys(kidsSchedule).forEach(kidsAgeGroup => {
            Object.keys(kidsSchedule[kidsAgeGroup] || {}).forEach(d => days.add(d));
        });
        const teensSchedule = this.schedule && this.schedule.teens ? this.schedule.teens : {};
        Object.keys(teensSchedule).forEach(d => days.add(d));
        const adultsSchedule = this.schedule && this.schedule.adults ? this.schedule.adults : {};
        Object.keys(adultsSchedule).forEach(adultsAgeGroup => {
            Object.keys(adultsSchedule[adultsAgeGroup] || {}).forEach(d => days.add(d));
        });
        const womenSchedule = this.schedule && this.schedule.women ? this.schedule.women : {};
        Object.keys(womenSchedule).forEach(d => days.add(d));
        return days;
    }
    
    /**
     * Whether the loaded schedule contains any classes at all.
     */
    scheduleHasAnyClasses() {
        if (!this.schedule) {
            return false;
        }
        return Array.from(this.collectScheduleDayKeys()).some(dayKey => this.getAllClassesForDay(dayKey).length > 0);
    }
    
    // Gather all classes for a given day from every schedule bucket.
    getAllClassesForDay(day) {
        let classes = [];

        const kidsSchedule = this.schedule && this.schedule.kids ? this.schedule.kids : {};
        Object.keys(kidsSchedule).forEach(kidsAgeGroup => {
            if (kidsSchedule[kidsAgeGroup] && kidsSchedule[kidsAgeGroup][day]) {
                classes = classes.concat(kidsSchedule[kidsAgeGroup][day]);
            }
        });

        const teensSchedule = this.schedule && this.schedule.teens ? this.schedule.teens : {};
        if (teensSchedule[day]) {
            classes = classes.concat(teensSchedule[day]);
        }

        const adultsSchedule = this.schedule && this.schedule.adults ? this.schedule.adults : {};
        Object.keys(adultsSchedule).forEach(adultsAgeGroup => {
            if (adultsSchedule[adultsAgeGroup] && adultsSchedule[adultsAgeGroup][day]) {
                classes = classes.concat(adultsSchedule[adultsAgeGroup][day]);
            }
        });

        const womenSchedule = this.schedule && this.schedule.women ? this.schedule.women : {};
        if (womenSchedule[day]) {
            classes = classes.concat(womenSchedule[day]);
        }

        return [...new Set(classes)];
    }
    
    // Gather kids classes for a day (name-based in case API buckets are mixed).
    getKidsClassesForDay(day) {
        const allClasses = this.getAllClassesForDay(day);
        return this.filterToBookableClasses(allClasses.filter(className => this.isKidsClassName(className)));
    }
    
    isKidsClassName(className) {
        if (typeof className !== 'string') {
            return false;
        }
        const hasKidsMarker = /(mini\s*warriors?|tiny\s*warriors?|warriors?\s*\(8\s*[-–]\s*12\)|5\s*[-–]\s*7|3\s*[-–]\s*4|8\s*[-–]\s*12|\bkids?\b)/i.test(className);
        const hasNonKidsMarker = /(adults?|core\s*skills|foundations?|teens?|13\+|combatives)/i.test(className);
        return hasKidsMarker && !hasNonKidsMarker;
    }
    
    isAdultClassName(className) {
        if (typeof className !== 'string') {
            return false;
        }
        const hasAdultMarker = /(adults?|all\s*levels|core\s*skills|foundations?|gi\s*class)/i.test(className);
        const hasNonAdultMarker = /(mini\s*warriors?|tiny\s*warriors?|warriors?\s*\(8\s*[-–]\s*12\)|5\s*[-–]\s*7|3\s*[-–]\s*4|8\s*[-–]\s*12|teens?|13\+|combatives)/i.test(className);
        return hasAdultMarker && !hasNonAdultMarker;
    }
    
    isTeenClassName(className) {
        if (typeof className !== 'string') {
            return false;
        }
        return /(teens?\s*\(?\s*13\+|13\+|teens?\s*&|combatives)/i.test(className);
    }
    
    /**
     * ClubWorx prospect free-trial sessions (Max. Prospects spaces, and/or
     * free_class). The schedule sends those display names in `bookable`.
     * Members-only classes stay on the timetable but are not offered here.
     *
     * @return {boolean}
     */
    hasBookableList() {
        return !!(this.schedule && Array.isArray(this.schedule.bookable));
    }

    /**
     * @param {string[]} classNames
     * @return {string[]}
     */
    filterToBookableClasses(classNames) {
        if (!this.hasBookableList()) {
            return classNames;
        }
        const allowed = new Set(this.schedule.bookable);
        return classNames.filter(className => allowed.has(className));
    }

    getWomenClassesForDay(day) {
        const list = (this.schedule && this.schedule.women && this.schedule.women[day]) || [];
        return this.filterToBookableClasses(list);
    }

    /**
     * Days that have bookable adult classes (schedule buckets first, then name fallback).
     *
     * @return {string[]}
     */
    getAdultScheduleDays() {
        return Array.from(this.collectScheduleDayKeys()).filter(dayKey => {
            return this.getAdultClassesForDay(dayKey).length > 0;
        });
    }

    /**
     * Dedicated trial session (event name contains "trial").
     *
     * @param {string} className
     * @return {boolean}
     */
    isAdultTrialClassName(className) {
        return typeof className === 'string' && /\btrial\b/i.test(className);
    }

    /**
     * Beginner adult class used when a location has no event named "Trial".
     * Advanced, private, sparring and combatives sessions are not a first class.
     *
     * @param {string} className
     * @return {boolean}
     */
    isBeginnerAdultClassName(className) {
        if (typeof className !== 'string') {
            return false;
        }
        if (this.isKidsClassName(className) || this.isTeenClassName(className)) {
            return false;
        }
        if (/(advanced|private|sparring|combatives)/i.test(className)) {
            return false;
        }
        return /(core\s*skills|all\s*levels|foundations?|\badults?\b)/i.test(className);
    }

    /**
     * Adult classes that could be offered on one day, before the trial filter.
     *
     * @param {string} day
     * @return {string[]}
     */
    adultClassCandidatesForDay(day) {
        const fromBuckets = [];
        const adultsSchedule = this.schedule && this.schedule.adults ? this.schedule.adults : {};
        Object.keys(adultsSchedule).forEach(ag => {
            const list = adultsSchedule[ag] && adultsSchedule[ag][day];
            if (Array.isArray(list) && list.length) {
                fromBuckets.push(...list);
            }
        });

        return [...new Set([
            ...fromBuckets,
            ...this.getAllClassesForDay(day).filter(className => this.isAdultClassName(className))
        ])];
    }

    /**
     * True when this location publishes a class whose name contains "Trial".
     * Sydney does; Northern Beaches does not.
     *
     * @return {boolean}
     */
    scheduleHasNamedAdultTrial() {
        return Array.from(this.collectScheduleDayKeys()).some(dayKey => {
            return this.adultClassCandidatesForDay(dayKey).some(className =>
                !this.isKidsClassName(className) &&
                !this.isTeenClassName(className) &&
                this.isAdultTrialClassName(className)
            );
        });
    }
    
    /**
     * Adult classes for one day.
     * Locations with a "Trial" event only offer those. Locations without one
     * offer beginner classes (All Levels, Core Skills) instead.
     *
     * @param {string} day
     * @return {string[]}
     */
    getAdultClassesForDay(day) {
        const candidates = this.adultClassCandidatesForDay(day);
        if (this.hasBookableList()) {
            return this.filterToBookableClasses(candidates).filter(className =>
                !this.isKidsClassName(className) && !this.isTeenClassName(className)
            );
        }

        const namedTrials = candidates.filter(className =>
            !this.isKidsClassName(className) &&
            !this.isTeenClassName(className) &&
            this.isAdultTrialClassName(className)
        );

        if (this.scheduleHasNamedAdultTrial()) {
            return namedTrials;
        }

        return candidates.filter(className => this.isBeginnerAdultClassName(className));
    }
    
    // Filter kids classes by visible age bracket in class name.
    filterKidsClassesByBracket(classes, ageGroup) {
        const list = Array.isArray(classes) ? classes : [];
        if (!ageGroup) {
            return list;
        }
        
        const miniWarriorsBracket = /(mini\s*warriors?|5\s*[-–]\s*7|\(5\s*[-–]\s*7\))/i;
        const warriors812Bracket = /(warriors?\s*\(8\s*[-–]\s*12\)|\b8\s*[-–]\s*12\b)/i;
        
        let filtered = list.filter(className => {
            if (typeof className !== 'string') {
                return false;
            }
            if (ageGroup === 'under6') {
                // Kids younger bracket: prefer Mini/Tiny Warriors classes.
                const isMiniOrTiny = /(mini\s*warriors?|tiny\s*warriors?|5\s*[-–]\s*7|3\s*[-–]\s*4|\(5\s*[-–]\s*7\)|\(3\s*[-–]\s*4\))/i.test(className);
                const isOlderOrTeen = /(8\s*[-–]\s*12|13\+|teens?|combatives)/i.test(className);
                return isMiniOrTiny && !isOlderOrTeen;
            }
            if (ageGroup === 'over6') {
                // Kids older bracket: show Warriors (8-12) classes.
                const isWarriors812 = warriors812Bracket.test(className);
                const isMini = /mini\s*warriors?/i.test(className);
                return isWarriors812 && !isMini;
            }
            return true;
        });
        
        // Safety fallback only when no class names carry age markers — otherwise
        // an empty bracket match means "no class for this age", not "show every kid class".
        if (filtered.length === 0) {
            const anyAgeMarked = list.some((className) => {
                if (typeof className !== 'string') {
                    return false;
                }
                return miniWarriorsBracket.test(className)
                    || warriors812Bracket.test(className)
                    || /(mini\s*warriors?|tiny\s*warriors?)/i.test(className);
            });
            if (!anyAgeMarked) {
                filtered = list.filter((className) => {
                    if (typeof className !== 'string') {
                        return false;
                    }
                    const isTeen = /(13\+|teens?|combatives)/i.test(className);
                    return !isTeen;
                });
            }
        }

        return filtered;
    }
    
    // Collect classes for teens based on strict age-group rules.
    getTeensClassesForDay(ageGroup, day) {
        const kidsClasses = this.getKidsClassesForDay(day);
        const teensBucket = (this.schedule && this.schedule.teens && this.schedule.teens[day]) || [];
        const adultsClasses = [];
        const adultsSchedule = this.schedule && this.schedule.adults ? this.schedule.adults : {};
        Object.keys(adultsSchedule).forEach(adultsAgeGroup => {
            if (adultsSchedule[adultsAgeGroup] && adultsSchedule[adultsAgeGroup][day]) {
                adultsClasses.push(...adultsSchedule[adultsAgeGroup][day]);
            }
        });
        
        const allClasses = [...new Set([...(teensBucket || []), ...(kidsClasses || []), ...adultsClasses])];
        
        if (ageGroup === 'under13') {
            // Under 13 teens: Warriors (8–12) only — not Mini/Tiny (5–7 / 3–4).
            return this.filterToBookableClasses(allClasses.filter(className => {
                if (typeof className !== 'string') {
                    return false;
                }
                if (/mini\s*warriors?|tiny\s*warriors?|\(5\s*[-–]\s*7\)|\(3\s*[-–]\s*4\)|\b5\s*[-–]\s*7\b|\b3\s*[-–]\s*4\b/i.test(className)) {
                    return false;
                }
                const isWarriors812 = /warriors?\s*\(\s*8\s*[-–]\s*12\s*\)|\b8\s*[-–]\s*12\b/i.test(className);
                const isTeens13 = /(teens?\s*\(?\s*13\+|13\+|combatives)/i.test(className);
                return isWarriors812 && !isTeens13;
            }));
        }
        
        if (ageGroup === 'over13') {
            // Over 13: teen-named classes (13+, 11–17, 12–17, combatives). Not adult classes.
            return this.filterToBookableClasses(allClasses.filter(className => {
                if (typeof className !== 'string') {
                    return false;
                }
                if (/\badults?\b/i.test(className)) {
                    return false;
                }
                if (/mini\s*warriors?|tiny\s*warriors?|\b8\s*[-–]\s*12\b/i.test(className)) {
                    return false;
                }
                return /(teenagers?|teens?|13\+|combatives)/i.test(className);
            }));
        }
        
        return this.filterToBookableClasses(allClasses);
    }
    
    // Utility methods for dropdown management
    resetDropdown(dropdown) {
        // Clear all options except the first one
        dropdown.innerHTML = '<option value="">Select...</option>';
        dropdown.value = '';
    }
    
    prefersReducedMotion() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    /**
     * Open a conditional field, growing its height so the fields under it move down.
     */
    showContainer(container) {
        if (!container) {
            return;
        }
        const wasClosed = container.dataset.reveal === 'closed' || container.style.display === 'none';
        container.dataset.reveal = 'open';
        const reduced = this.prefersReducedMotion() || typeof gsap === 'undefined';
        if (reduced) {
            if (typeof gsap !== 'undefined') {
                gsap.killTweensOf(container);
            }
            container.style.display = 'block';
            container.style.height = '';
            container.style.opacity = '';
            container.style.overflow = '';
            container.style.marginBottom = '';
            return;
        }

        gsap.killTweensOf(container);
        if (!wasClosed && container.offsetHeight > 0) {
            container.style.height = 'auto';
            container.style.opacity = '1';
            container.style.overflow = '';
            return;
        }

        const startHeight = container.style.display === 'none' ? 0 : container.offsetHeight;
        container.style.display = 'block';
        const startMargin = startHeight === 0 ? '0px' : window.getComputedStyle(container).marginBottom;
        container.style.overflow = 'hidden';
        container.style.height = 'auto';
        container.style.marginBottom = '';
        const endHeight = container.scrollHeight;
        const endMargin = window.getComputedStyle(container).marginBottom;
        container.style.height = startHeight + 'px';
        container.style.marginBottom = startMargin;
        container.style.opacity = startHeight === 0 ? '0' : (container.style.opacity || '1');

        gsap.to(container, {
            height: endHeight,
            marginBottom: endMargin,
            opacity: 1,
            duration: 0.45,
            ease: 'power2.out',
            onComplete: () => {
                if (container.dataset.reveal !== 'open') {
                    return;
                }
                container.style.height = 'auto';
                container.style.overflow = '';
                container.style.marginBottom = '';
                container.style.opacity = '';
            }
        });
    }

    /**
     * Collapse a conditional field so the fields under it move up.
     */
    hideContainer(container) {
        if (!container) {
            return;
        }
        const alreadyClosed = container.dataset.reveal === 'closed' && container.style.display === 'none';
        container.dataset.reveal = 'closed';
        if (alreadyClosed) {
            return;
        }

        const reduced = this.prefersReducedMotion() || typeof gsap === 'undefined';
        if (reduced || container.style.display === 'none') {
            if (typeof gsap !== 'undefined') {
                gsap.killTweensOf(container);
            }
            container.style.display = 'none';
            container.style.height = '';
            container.style.opacity = '';
            container.style.overflow = '';
            container.style.marginBottom = '';
            return;
        }

        gsap.killTweensOf(container);
        container.style.overflow = 'hidden';
        gsap.to(container, {
            height: 0,
            marginBottom: 0,
            opacity: 0,
            duration: 0.32,
            ease: 'power2.inOut',
            onComplete: () => {
                if (container.dataset.reveal !== 'closed') {
                    return;
                }
                container.style.display = 'none';
                container.style.height = '';
                container.style.opacity = '';
                container.style.overflow = '';
                container.style.marginBottom = '';
            }
        });
    }
    
    capitalizeFirst(str) {
        return str.charAt(0).toUpperCase() + str.slice(1);
    }
    
    // Helper method to compare class times for sorting
    compareClassTimes(classA, classB) {
        // Extract time from class strings like "General Gi Class - 6:00 PM"
        const extractTime = (classStr) => {
            const timeMatch = classStr.match(/- (\d{1,2}:\d{2} [AP]M)$/);
            return timeMatch ? timeMatch[1] : '12:00 AM';
        };
        
        // Convert time to minutes for comparison
        const timeToMinutes = (time) => {
            const parts = time.match(/(\d{1,2}):(\d{2}) ([AP]M)/);
            if (!parts) return 0;
            
            let hours = parseInt(parts[1]);
            const minutes = parseInt(parts[2]);
            const ampm = parts[3];
            
            if (ampm === 'PM' && hours !== 12) hours += 12;
            if (ampm === 'AM' && hours === 12) hours = 0;
            
            return hours * 60 + minutes;
        };
        
        const timeA = extractTime(classA);
        const timeB = extractTime(classB);
        
        return timeToMinutes(timeA) - timeToMinutes(timeB);
    }
    
    // Update form status (reusing pattern from management.css:102-123)
    updateFormStatus(message, type = 'ready') {
        if (this.elements && this.elements.formStatus) {
            this.elements.formStatus.textContent = message;
            this.elements.formStatus.className = `form-status ${type}`;
            this.elements.formStatus.style.display = message ? 'block' : 'none';
        } else {
            console.log('📊 Form status:', message, `(${type})`);
        }
    }
    
    // Show loading overlay (reusing pattern from management.html:149-155)
    showLoading(message = 'Processing...') {
        this.elements.loadingText.textContent = message;
        this.elements.loadingOverlay.style.display = 'flex';
    }
    
    // Hide loading overlay
    hideLoading() {
        this.elements.loadingOverlay.style.display = 'none';
    }
    
    // Show success modal (reusing pattern from management.html:157-167)
    showSuccessModal() {
        // Check if this was a duplicate booking
        const isDuplicate = this.formData.clubworx && this.formData.clubworx.bookingData && this.formData.clubworx.bookingData.duplicate;
        
        if (isDuplicate) {
            this.elements.modalTitle.textContent = 'Already Booked!';
            this.elements.modalMessage.textContent = 'Good news! You already have a trial class booking for this session.\n\nWe\'ll contact you within 24 hours with additional details.';
        } else {
            this.elements.modalTitle.textContent = 'Trial Class Booked!';
            
            let message = 'Thank you! Your trial class has been booked successfully.';
            
            // Add specific class details if available
            if (this.formData.clubworx && this.formData.clubworx.eventDetails) {
            const event = this.formData.clubworx.eventDetails;
            const eventDate = new Date(event.event_start_at);
            const dateStr = eventDate.toLocaleDateString('en-AU');
            const timeStr = eventDate.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' });
            
            // Only show location/instructor lines when we actually have a value.
            const detailLines = [
                `📛 Class: ${event.event_name}`,
                `📅 Date: ${dateStr}`,
                `🕐 Time: ${timeStr}`
            ];
            if (event.location_name) {
                detailLines.push(`📍 Location: ${event.location_name}`);
            }
            if (event.instructor_name) {
                detailLines.push(`🎓 Instructor: ${event.instructor_name}`);
            }

            message = `Your trial class has been booked!\n\n` +
                     `${detailLines.join('\n')}\n\n` +
                     `We'll contact you within 24 hours with additional details and waiver information.`;
        }
            
            this.elements.modalMessage.textContent = message;
        }

        if (this.elements.modalOk) {
            this.elements.modalOk.textContent = 'Close';
        }
        
        this.elements.modal.style.display = 'flex';
    }
    
    // Handle add to calendar
    handleAddToCalendar() {
        console.log('📅 Add to calendar clicked');
        
        if (this.formData.clubworx && this.formData.clubworx.eventDetails) {
            this.createCalendarEvent(this.formData.clubworx.eventDetails);
        } else {
            // Fallback for basic booking info
            this.createBasicCalendarEvent();
        }
        
        // Track calendar event in GA4
        if (typeof gtag === 'function') {
            gtag('event', 'click', {
                event_category: 'engagement',
                event_label: 'add_to_calendar'
            });
        }
    }
    
    // Create calendar event with booking details
    createCalendarEvent(eventDetails) {
        const startDate = new Date(eventDetails.event_start_at);
        const endDate = new Date(eventDetails.event_end_at || eventDetails.event_start_at);
        
        // If no end time provided, assume 1 hour duration
        if (!eventDetails.event_end_at) {
            endDate.setHours(startDate.getHours() + 1);
        }
        
        const eventData = {
            title: `Trial Class: ${eventDetails.event_name}`,
            start: this.formatDateForCalendar(startDate),
            end: this.formatDateForCalendar(endDate),
            description: this.buildEventDescription(eventDetails),
            location: eventDetails.location_name || this.getClubDisplayName()
        };
        
        this.showCalendarOptions(eventData);
    }
    
    // Create basic calendar event when detailed info isn't available
    createBasicCalendarEvent() {
        const eventData = {
            title: `Trial Class: ${this.formData.program.selectedClass}`,
            start: '', // Will be filled in by academy
            end: '',
            description: this.buildBasicEventDescription(),
            location: this.getClubDisplayName()
        };
        
        this.showCalendarOptions(eventData);
    }
    
    // Format date for calendar systems (YYYYMMDDTHHMMSSZ)
    formatDateForCalendar(date) {
        return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    }
    
    // Build detailed event description
    buildEventDescription(eventDetails) {
        let description = `${this.getTrialIntro()}\n\n`;
        description += `Class: ${eventDetails.event_name}\n`;
        if (eventDetails.instructor_name) {
            description += `Instructor: ${eventDetails.instructor_name}\n`;
        }
        description += `Location: ${eventDetails.location_name || this.getClubDisplayName()}\n\n`;
        description += `Student: ${this.formData.personal.firstName} ${this.formData.personal.lastName}\n`;
        description += `Experience: ${this.formData.preferences.experience}\n\n`;
        description += `Please arrive 15 minutes early for your trial class.\n`;
        description += `What to bring: Comfortable workout clothes, water bottle.\n\n`;
        description += `Contact: ${this.getClubDisplayName()}\n`;
        description += `Website: ${this.getClubWebsiteUrl()}`;
        
        return description;
    }
    
    // Build basic event description
    buildBasicEventDescription() {
        let description = `${this.getTrialIntro()}\n\n`;
        description += `Class: ${this.formData.program.selectedClass}\n`;
        description += `Student: ${this.formData.personal.firstName} ${this.formData.personal.lastName}\n`;
        description += `Experience: ${this.formData.preferences.experience}\n\n`;
        description += `Please arrive 15 minutes early for your trial class.\n`;
        description += `What to bring: Comfortable workout clothes, water bottle.\n\n`;
        description += `Note: We will contact you within 24 hours to confirm the exact time and date.\n\n`;
        description += `Contact: ${this.getClubDisplayName()}\n`;
        description += `Website: ${this.getClubWebsiteUrl()}`;
        
        return description;
    }
    
    // Show calendar options to user
    showCalendarOptions(eventData) {
        const googleUrl = this.createGoogleCalendarUrl(eventData);
        const outlookUrl = this.createOutlookCalendarUrl(eventData);
        const icsData = this.createICSFile(eventData);
        
        // Create temporary modal content for calendar options
        const originalTitle = this.elements.modalTitle.textContent;
        const originalMessage = this.elements.modalMessage.textContent;
        
        this.elements.modalTitle.textContent = '📅 Add to Calendar';
        this.elements.modalMessage.innerHTML = `
            <p>Choose your calendar app:</p>
            <div style="display: flex; flex-direction: column; gap: 0.5rem; margin: 1rem 0;">
                <a href="${googleUrl}" target="_blank" class="btn btn-secondary" style="text-decoration: none;">
                    📅 Google Calendar
                </a>
                <a href="${outlookUrl}" target="_blank" class="btn btn-secondary" style="text-decoration: none;">
                    📅 Outlook Calendar
                </a>
                <button onclick="bookingManager.downloadICS('${btoa(icsData)}')" class="btn btn-secondary">
                    📅 Download ICS File
                </button>
            </div>
        `;
        
        console.log('📅 Calendar options displayed');
    }
    
    // Create Google Calendar URL
    createGoogleCalendarUrl(eventData) {
        const baseUrl = 'https://calendar.google.com/calendar/render?action=TEMPLATE';
        const params = new URLSearchParams({
            text: eventData.title,
            dates: `${eventData.start}/${eventData.end}`,
            details: eventData.description,
            location: eventData.location
        });
        
        return `${baseUrl}&${params.toString()}`;
    }
    
    // Create Outlook Calendar URL
    createOutlookCalendarUrl(eventData) {
        const baseUrl = 'https://outlook.live.com/calendar/0/deeplink/compose';
        const params = new URLSearchParams({
            subject: eventData.title,
            startdt: eventData.start,
            enddt: eventData.end,
            body: eventData.description,
            location: eventData.location
        });
        
        return `${baseUrl}?${params.toString()}`;
    }
    
    // Create ICS file content
    createICSFile(eventData) {
        const ics = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//Clubworx//Trial Booking//EN',
            'BEGIN:VEVENT',
            `UID:${Date.now()}@${this.getIcsDomain()}`,
            `DTSTAMP:${this.formatDateForCalendar(new Date())}`,
            `DTSTART:${eventData.start}`,
            `DTEND:${eventData.end}`,
            `SUMMARY:${eventData.title}`,
            `DESCRIPTION:${eventData.description.replace(/\n/g, '\\n')}`,
            `LOCATION:${eventData.location}`,
            'END:VEVENT',
            'END:VCALENDAR'
        ].join('\r\n');
        
        return ics;
    }
    
    // Download ICS file
    downloadICS(encodedData) {
        const icsData = atob(encodedData);
        const blob = new Blob([icsData], { type: 'text/calendar;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'trial-class-booking.ics';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        console.log('📅 ICS file downloaded');
        
        // Track download in GA4
        const mode = this.getCxSettings().analyticsMode || 'none';
        if (mode === 'gtm') {
            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({
                event: 'calendar_download',
                event_category: 'engagement',
                event_label: 'calendar_download'
            });
        } else if (mode === 'ga4' && typeof gtag === 'function') {
            gtag('event', 'download', {
                event_category: 'engagement',
                event_label: 'calendar_download'
            });
        }
    }
    
    // Close the confirmation popup. It stays on this page.
    handleModalClose() {
        this.hideModal();
    }
    
    // Hide modal
    hideModal() {
        this.elements.modal.style.display = 'none';
        
        // Reset form after successful submission
        if (!this.isSubmitting) {
            this.resetForm();
        }
    }
    
    // Reset form
    resetForm() {
        this.elements.form.reset();
        this.formData = {};
        
        // Clear all field errors
        Object.keys(this.validationRules).forEach(fieldName => {
            this.clearFieldError(fieldName);
        });
        
        this.updateFormStatus('Ready');
        console.log('🔄 Form reset');
    }
    
    // Track GA4 form start event - Attribution focused
    // GA4 automatically uses beacon transport when needed
    trackGA4FormStart() {
        this.pushOrGtagEvent('form_start', {
            event_category: 'form',
            event_label: 'trial_booking_started'
        });
    }
    
    // Keyboard shortcuts
    handleKeyboard(e) {
        // ESC to close modal
        if (e.key === 'Escape' && this.elements.modal.style.display === 'flex') {
            this.handleModalClose();
        }
        
        // Ctrl+Enter to submit form (if valid)
        if (e.ctrlKey && e.key === 'Enter' && !this.isSubmitting) {
            e.preventDefault();
            this.elements.form.dispatchEvent(new Event('submit'));
        }
    }
}

// Initialize the booking manager
const bookingManager = new TrialClassBookingManager();