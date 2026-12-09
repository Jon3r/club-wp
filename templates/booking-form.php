<?php
/**
 * Booking Form Template — multi-step trial booking
 * Steps: 1 Class → 2 Details → 3 Review
 *
 * Master shortcode shows gym cards. Location-specific shortcodes lock the gym.
 */

if (!defined('ABSPATH')) {
    exit;
}

if (!isset($clubworx_location_slug)) {
    $clubworx_location_slug = Clubworx_Locations::get_default_slug();
}
if (!isset($clubworx_master_form)) {
    $clubworx_master_form = false;
}
if (!isset($clubworx_location_choices)) {
    $clubworx_location_choices = array($clubworx_location_slug);
}
if (!isset($clubworx_all_locations)) {
    $clubworx_all_locations = Clubworx_Locations::all();
}
if (!isset($clubworx_locked_program)) {
    $clubworx_locked_program = '';
}

$settings = get_option('clubworx_integration_settings', array());
$submit_text = isset($settings['form_submit_button_text']) && $settings['form_submit_button_text'] !== ''
    ? $settings['form_submit_button_text']
    : __('Confirm my free trial', 'clubworx-integration');

$locked_location_label = '';
if (!$clubworx_master_form && $clubworx_location_slug !== '') {
    $locked_location_label = isset($clubworx_all_locations[$clubworx_location_slug]['label'])
        ? $clubworx_all_locations[$clubworx_location_slug]['label']
        : $clubworx_location_slug;
}

$program_catalog = array(
    'adults' => array(
        'label' => __('Adults', 'clubworx-integration'),
        'detail' => __('Beginner-friendly', 'clubworx-integration'),
    ),
    'teens' => array(
        'label' => __('Teens', 'clubworx-integration'),
        'detail' => __('Check the session age group', 'clubworx-integration'),
    ),
    'kids' => array(
        'label' => __('Kids', 'clubworx-integration'),
        'detail' => __('Choose the matching age group', 'clubworx-integration'),
    ),
    'women' => array(
        'label' => __('She Fights Back', 'clubworx-integration'),
        'detail' => __('Women-only training', 'clubworx-integration'),
    ),
);
$locked_program_meta = ($clubworx_locked_program !== '' && isset($program_catalog[$clubworx_locked_program]))
    ? $program_catalog[$clubworx_locked_program]
    : null;
$has_location_step = $clubworx_master_form || $locked_location_label !== '';
$program_step_num = $has_location_step ? '2' : '1';
?>

<div class="clubworx-booking-wrapper<?php echo $clubworx_master_form ? ' clubworx-booking-wrapper--master' : ' clubworx-booking-wrapper--single'; ?><?php echo $locked_program_meta ? ' clubworx-booking-wrapper--locked-program' : ''; ?>" data-account="<?php echo esc_attr($clubworx_location_slug); ?>"<?php echo $clubworx_master_form ? ' data-master-form="true"' : ''; ?><?php echo $locked_location_label !== '' ? ' data-location-label="' . esc_attr($locked_location_label) . '"' : ''; ?><?php echo $clubworx_locked_program !== '' ? ' data-program="' . esc_attr($clubworx_locked_program) . '"' : ''; ?>>
    <div class="main-layout">
        <main class="main-content">
            <div class="booking-card clubworx-steps-card">

                <nav class="clubworx-step-progress" aria-label="<?php esc_attr_e('Booking steps', 'clubworx-integration'); ?>">
                    <ol class="clubworx-step-progress__list">
                        <li class="clubworx-step-progress__item is-active" data-progress-step="1">
                            <span class="clubworx-step-progress__num">1</span>
                            <span class="clubworx-step-progress__label"><?php _e('Class', 'clubworx-integration'); ?></span>
                        </li>
                        <li class="clubworx-step-progress__item" data-progress-step="2">
                            <span class="clubworx-step-progress__num">2</span>
                            <span class="clubworx-step-progress__label"><?php _e('Details', 'clubworx-integration'); ?></span>
                        </li>
                        <li class="clubworx-step-progress__item" data-progress-step="3">
                            <span class="clubworx-step-progress__num">3</span>
                            <span class="clubworx-step-progress__label"><?php _e('Review', 'clubworx-integration'); ?></span>
                        </li>
                    </ol>
                </nav>

                <form id="trialBookingForm" class="booking-form clubworx-step-form" novalidate>
                    <input type="hidden" name="clubworx_account" id="clubworxAccountField" value="<?php echo esc_attr($clubworx_location_slug); ?>" />

                    <!-- Hidden selects keep the existing schedule / booking pipeline -->
                    <div class="clubworx-sync-fields" hidden aria-hidden="true">
                        <?php if ($clubworx_master_form && count($clubworx_location_choices) > 0) : ?>
                        <select id="clubworxLocationSelect" name="clubworxLocation" tabindex="-1">
                            <option value=""><?php _e('Select a location', 'clubworx-integration'); ?></option>
                            <?php foreach ($clubworx_location_choices as $choice_slug) : ?>
                                <?php
                                $choice_label = isset($clubworx_all_locations[$choice_slug]['label'])
                                    ? $clubworx_all_locations[$choice_slug]['label']
                                    : $choice_slug;
                                ?>
                                <option value="<?php echo esc_attr($choice_slug); ?>"><?php echo esc_html($choice_label); ?></option>
                            <?php endforeach; ?>
                        </select>
                        <?php endif; ?>
                        <select id="programInfo" name="programInfo" tabindex="-1">
                            <option value=""></option>
                            <?php foreach ($program_catalog as $program_key => $program_meta) : ?>
                                <?php if ($locked_program_meta && $program_key !== $clubworx_locked_program) { continue; } ?>
                                <option value="<?php echo esc_attr($program_key); ?>"<?php selected($clubworx_locked_program, $program_key); ?>><?php echo esc_html($program_meta['label']); ?></option>
                            <?php endforeach; ?>
                        </select>
                        <select id="ageGroup" name="ageGroup" tabindex="-1">
                            <option value=""></option>
                        </select>
                        <select id="day" name="day" tabindex="-1">
                            <option value=""></option>
                        </select>
                        <select id="class" name="class" tabindex="-1">
                            <option value=""></option>
                        </select>
                        <!-- Compatibility hooks for schedule helpers that show/hide these -->
                        <div id="ageGroupContainer"></div>
                        <div id="dayContainer"></div>
                        <div id="classContainer"></div>
                        <div id="bookingSection"></div>
                    </div>

                    <!-- Step 1: Class -->
                    <section class="clubworx-book-step" data-book-step="1" aria-labelledby="clubworxStep1Heading">
                        <h3 id="clubworxStep1Heading"><?php _e('Choose your class', 'clubworx-integration'); ?></h3>
                        <p class="clubworx-step-lead"><?php _e('Change either selection if needed. All times shown are Sydney local time.', 'clubworx-integration'); ?></p>

                        <?php if ($clubworx_master_form && count($clubworx_location_choices) > 0) : ?>
                        <div class="clubworx-choice-block" data-choice-block="location">
                            <h4 class="clubworx-choice-block__title"><span>1</span> <?php _e('Gym', 'clubworx-integration'); ?></h4>
                            <div class="clubworx-choice-grid clubworx-choice-grid--locations" id="clubworxLocationCards" role="listbox" aria-label="<?php esc_attr_e('Gym', 'clubworx-integration'); ?>">
                                <?php foreach ($clubworx_location_choices as $choice_slug) : ?>
                                    <?php
                                    $choice_label = isset($clubworx_all_locations[$choice_slug]['label'])
                                        ? $clubworx_all_locations[$choice_slug]['label']
                                        : $choice_slug;
                                    ?>
                                    <button type="button" class="clubworx-choice-card" role="option" data-location="<?php echo esc_attr($choice_slug); ?>" aria-selected="false">
                                        <strong><?php echo esc_html($choice_label); ?></strong>
                                    </button>
                                <?php endforeach; ?>
                            </div>
                        </div>
                        <?php elseif ($locked_location_label !== '') : ?>
                        <div class="clubworx-choice-block clubworx-choice-block--locked" data-choice-block="location">
                            <h4 class="clubworx-choice-block__title"><span>1</span> <?php _e('Gym', 'clubworx-integration'); ?></h4>
                            <div class="clubworx-choice-card is-selected is-locked" aria-current="true">
                                <strong><?php echo esc_html($locked_location_label); ?></strong>
                                <small><?php _e('This page’s location', 'clubworx-integration'); ?></small>
                            </div>
                        </div>
                        <?php endif; ?>

                        <?php if ($locked_program_meta) : ?>
                        <div class="clubworx-choice-block clubworx-choice-block--locked" data-choice-block="program">
                            <h4 class="clubworx-choice-block__title"><span><?php echo esc_html($program_step_num); ?></span> <?php _e('Programme', 'clubworx-integration'); ?></h4>
                            <div class="clubworx-choice-card is-selected is-locked" aria-current="true" data-program="<?php echo esc_attr($clubworx_locked_program); ?>">
                                <strong><?php echo esc_html($locked_program_meta['label']); ?></strong>
                                <small><?php echo esc_html($locked_program_meta['detail']); ?></small>
                            </div>
                        </div>
                        <?php else : ?>
                        <div class="clubworx-choice-block" data-choice-block="program" hidden>
                            <h4 class="clubworx-choice-block__title"><span><?php echo esc_html($program_step_num); ?></span> <?php _e('Programme', 'clubworx-integration'); ?></h4>
                            <div class="clubworx-choice-grid clubworx-choice-grid--programs" id="clubworxProgramCards" role="listbox" aria-label="<?php esc_attr_e('Programme', 'clubworx-integration'); ?>">
                                <?php foreach ($program_catalog as $program_key => $program_meta) : ?>
                                <button type="button" class="clubworx-choice-card" role="option" data-program="<?php echo esc_attr($program_key); ?>" aria-selected="false">
                                    <strong><?php echo esc_html($program_meta['label']); ?></strong>
                                    <small><?php echo esc_html($program_meta['detail']); ?></small>
                                </button>
                                <?php endforeach; ?>
                            </div>
                        </div>
                        <?php endif; ?>

                        <div class="clubworx-choice-block" data-choice-block="age" id="clubworxAgeBlock" hidden>
                            <h4 class="clubworx-choice-block__title" id="clubworxAgeHeading"><span id="clubworxAgeStepNum"><?php echo $has_location_step ? '3' : '2'; ?></span> <span id="ageGroupLabel"><?php _e('Age group', 'clubworx-integration'); ?></span></h4>
                            <div class="clubworx-choice-grid" id="clubworxAgeCards" role="listbox" aria-label="<?php esc_attr_e('Age group', 'clubworx-integration'); ?>"></div>
                        </div>

                        <div class="clubworx-choice-block" data-choice-block="date" id="clubworxDateBlock" hidden>
                            <h4 class="clubworx-choice-block__title"><span id="clubworxDateStepNum"><?php echo $has_location_step ? '3' : '2'; ?></span> <?php _e('Choose a date', 'clubworx-integration'); ?></h4>
                            <div class="clubworx-week-nav">
                                <button type="button" class="clubworx-week-nav__btn" data-week-delta="-1" aria-label="<?php esc_attr_e('Previous week', 'clubworx-integration'); ?>">‹</button>
                                <p class="clubworx-week-nav__label" id="clubworxWeekLabel"></p>
                                <button type="button" class="clubworx-week-nav__btn" data-week-delta="1" aria-label="<?php esc_attr_e('Next week', 'clubworx-integration'); ?>">›</button>
                            </div>
                            <div class="clubworx-week-strip" id="clubworxWeekStrip" role="listbox" aria-label="<?php esc_attr_e('Dates', 'clubworx-integration'); ?>"></div>
                            <div class="clubworx-session-list" id="clubworxSessionList" hidden></div>
                            <p class="clubworx-hint" id="clubworxDateHint"><?php _e('Select a gym and programme to see dates over the next four weeks.', 'clubworx-integration'); ?></p>
                        </div>

                        <div id="formStatus" class="form-status" style="display: none;" role="status" aria-live="polite"></div>

                        <div class="clubworx-step-actions">
                            <button type="button" class="submit-btn clubworx-next-btn" data-next-step="2" disabled>
                                <?php _e('Continue to my details', 'clubworx-integration'); ?> <span aria-hidden="true">→</span>
                            </button>
                        </div>
                    </section>

                    <!-- Step 2: Details -->
                    <section class="clubworx-book-step" data-book-step="2" hidden aria-labelledby="clubworxStep2Heading">
                        <h3 id="clubworxStep2Heading"><?php _e('Your details', 'clubworx-integration'); ?></h3>
                        <p class="clubworx-step-lead"><?php _e('We’ll use these for your booking confirmation and so your coach can contact you before class.', 'clubworx-integration'); ?></p>

                        <div class="form-section clubworx-details-section">
                            <div class="form-row">
                                <div class="form-group">
                                    <label for="firstName"><?php _e('First name', 'clubworx-integration'); ?> *</label>
                                    <input type="text" id="firstName" name="firstName" autocomplete="given-name" required>
                                </div>
                                <div class="form-group">
                                    <label for="lastName"><?php _e('Last name', 'clubworx-integration'); ?> *</label>
                                    <input type="text" id="lastName" name="lastName" autocomplete="family-name" required>
                                </div>
                            </div>

                            <div class="form-row">
                                <div class="form-group">
                                    <label for="email"><?php _e('Email', 'clubworx-integration'); ?> *</label>
                                    <input type="email" id="email" name="email" autocomplete="email" required>
                                </div>
                                <div class="form-group">
                                    <label for="phone"><?php _e('Mobile', 'clubworx-integration'); ?> *</label>
                                    <input type="tel" id="phone" name="phone" autocomplete="tel" pattern="(0[1-9][\d\s]{8,9}|[\+]?[1-9][\d\s]{0,20})" placeholder="0422 123 456" required>
                                </div>
                            </div>

                            <div class="form-group">
                                <label for="experience"><?php _e('Previous martial arts experience', 'clubworx-integration'); ?></label>
                                <select id="experience" name="experience">
                                    <option value="none"><?php _e('No experience', 'clubworx-integration'); ?></option>
                                    <option value="beginner"><?php _e('Beginner (less than 1 year)', 'clubworx-integration'); ?></option>
                                    <option value="intermediate"><?php _e('Intermediate (1–3 years)', 'clubworx-integration'); ?></option>
                                    <option value="advanced"><?php _e('Advanced (3+ years)', 'clubworx-integration'); ?></option>
                                </select>
                            </div>

                            <div class="form-group">
                                <label for="goals"><?php _e('Anything you want us to know?', 'clubworx-integration'); ?></label>
                                <textarea id="goals" name="goals" rows="3"></textarea>
                            </div>
                        </div>

                        <div class="clubworx-step-actions clubworx-step-actions--split">
                            <button type="button" class="btn btn-secondary clubworx-back-btn" data-back-step="1"><?php _e('Back', 'clubworx-integration'); ?></button>
                            <button type="button" class="submit-btn clubworx-next-btn" data-next-step="3">
                                <?php _e('Review booking', 'clubworx-integration'); ?> <span aria-hidden="true">→</span>
                            </button>
                        </div>
                    </section>

                    <!-- Step 3: Review -->
                    <section class="clubworx-book-step" data-book-step="3" hidden aria-labelledby="clubworxStep3Heading">
                        <h3 id="clubworxStep3Heading"><?php _e('Check your booking', 'clubworx-integration'); ?></h3>
                        <p class="clubworx-step-lead"><?php _e('Confirm the details below, then submit your free trial.', 'clubworx-integration'); ?></p>

                        <dl class="clubworx-review-summary">
                            <div>
                                <dt><?php _e('Class', 'clubworx-integration'); ?></dt>
                                <dd data-summary-class></dd>
                            </div>
                            <div>
                                <dt><?php _e('Name', 'clubworx-integration'); ?></dt>
                                <dd data-summary-name></dd>
                            </div>
                            <div>
                                <dt><?php _e('Contact', 'clubworx-integration'); ?></dt>
                                <dd data-summary-contact></dd>
                            </div>
                            <div data-summary-message-row hidden>
                                <dt><?php _e('Notes', 'clubworx-integration'); ?></dt>
                                <dd data-summary-message></dd>
                            </div>
                        </dl>

                        <div class="clubworx-step-actions clubworx-step-actions--split">
                            <button type="button" class="btn btn-secondary clubworx-back-btn" data-back-step="2"><?php _e('Back', 'clubworx-integration'); ?></button>
                            <button type="submit" class="submit-btn" id="clubworxConfirmSubmit">
                                <?php echo esc_html($submit_text); ?> <span aria-hidden="true">→</span>
                            </button>
                        </div>
                    </section>
                </form>
            </div>
        </main>
    </div>

    <div id="confirmationModal" class="modal" style="display: none;">
        <div class="modal-content">
            <h3 id="confirmTitle"><?php _e('You’re booked', 'clubworx-integration'); ?></h3>
            <p id="confirmMessage"><?php _e('Your trial class has been confirmed. We’ll be in touch before class.', 'clubworx-integration'); ?></p>
            <div class="modal-actions">
                <button id="addToCalendar" class="btn btn-secondary"><?php _e('Add to Calendar', 'clubworx-integration'); ?></button>
                <button id="confirmOk" class="btn btn-primary"><?php _e('Close', 'clubworx-integration'); ?></button>
            </div>
        </div>
    </div>

    <div id="loadingOverlay" class="loading-overlay" style="display: none;">
        <div class="loading-content">
            <div class="loading-spinner"></div>
            <p id="loadingText"><?php _e('Confirming your class…', 'clubworx-integration'); ?></p>
        </div>
    </div>
</div>
