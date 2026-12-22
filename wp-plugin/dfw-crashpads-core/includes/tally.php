<?php
/**
 * DFW Crashpads Core: where the application form loses people.
 *
 * Google Analytics covers visits and where they came from. This covers what it
 * cannot see: mistakes on the form, the bot check failing, applications the
 * site turned down, and people whose browser blocks Google. It keeps one number
 * per step per day in the database. No cookies, no addresses, nothing about a
 * person, nothing sent anywhere else.
 *
 * Shown on Settings > DFW Crashpads. To switch it off:
 *   add_filter( 'dfw_tally_on', '__return_false' );
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function dfw_tally_steps() {
	return array(
		'view'        => 'Opened a page that has the form',
		'seen'        => 'Had the form on screen',
		'start'       => 'Started filling it in',
		'send'        => 'Pressed send',
		'sent'        => 'Applications received',
		'no_name'     => 'Pressed send without a name',
		'no_phone'    => 'Pressed send without a full phone number',
		'no_email'    => 'Pressed send with a mistyped email',
		'bot_tick'    => 'Bot check asked for a tick',
		'bot_blocked' => 'Bot check could not load',
		'refused'     => 'Turned down by the site after sending',
		'trap'        => 'Thrown away as a bot',
	);
}

function dfw_tally_table() {
	global $wpdb;
	return $wpdb->prefix . 'dfw_tally';
}

/** Make the table the first time it is needed. Updating a plugin does not run its activation step. */
function dfw_tally_install() {
	if ( '1' === get_option( 'dfw_tally_db' ) ) {
		return;
	}
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta( 'CREATE TABLE ' . dfw_tally_table() . " (
		day date NOT NULL,
		step varchar(20) NOT NULL,
		n int(10) unsigned NOT NULL DEFAULT 0,
		PRIMARY KEY  (day,step)
	) " . $wpdb->get_charset_collate() . ';' );
	update_option( 'dfw_tally_db', '1' );
}
add_action( 'admin_init', 'dfw_tally_install' );

/** Add one, unless this is someone signed in to WordPress or a bot that says so. */
function dfw_tally_add( $step ) {
	$ua = isset( $_SERVER['HTTP_USER_AGENT'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) ) : '';
	if ( ! isset( dfw_tally_steps()[ $step ] ) || ! apply_filters( 'dfw_tally_on', true )
		|| is_user_logged_in() || wp_validate_auth_cookie( '', 'logged_in' )
		|| ! $ua || preg_match( '/bot|crawl|spider|slurp|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|curl|wget|python|java\/|go-http|axios|node-fetch|phantom|selenium/i', $ua ) ) {
		return;
	}
	global $wpdb;
	dfw_tally_install();
	$wpdb->query( $wpdb->prepare( 'INSERT INTO ' . dfw_tally_table() . ' (day, step, n) VALUES (%s, %s, 1) ON DUPLICATE KEY UPDATE n = n + 1', current_time( 'Y-m-d' ), $step ) );
}

add_action( 'rest_api_init', function () {
	register_rest_route( 'dfw/v1', '/tally', array(
		'methods'             => 'POST',
		'permission_callback' => '__return_true',
		'callback'            => function ( $request ) {
			$from = $request->get_header( 'origin' ) ? $request->get_header( 'origin' ) : $request->get_header( 'referer' );
			$step = (string) $request->get_param( 'e' );
			// These three are only ever counted by the server itself.
			if ( $from && wp_parse_url( $from, PHP_URL_HOST ) === wp_parse_url( home_url(), PHP_URL_HOST ) && ! in_array( $step, array( 'sent', 'refused', 'trap' ), true ) ) {
				dfw_tally_add( $step );
			}
			return new WP_REST_Response( null, 204 );
		},
	) );
} );

/** Printed right after the form, so it works on cached pages. */
function dfw_tally_script() {
	if ( ! apply_filters( 'dfw_tally_on', true ) || is_user_logged_in() ) {
		return '';
	}
	// Back with an error is the same visit, so it is not a new view.
	$again = ! empty( $GLOBALS['dfw_core_errors'] );
	ob_start();
	?>
	<script>
	(function () {
		if (navigator.webdriver || !navigator.sendBeacon) { return; }
		var form = document.querySelector('form.dfw-apply'), done = <?php echo $again ? '{ view: 1, seen: 1, start: 1, send: 1 }' : '{}'; ?>;
		/* Each step counts once per page view. */
		window.dfwTally = function (step) {
			if (done[step]) { return; }
			done[step] = 1;
			if (step === 'send') { form.elements.dfw_counted.value = '1'; }
			try { navigator.sendBeacon(<?php echo wp_json_encode( rest_url( 'dfw/v1/tally' ) ); ?>, new URLSearchParams({ e: step })); } catch (e) {}
		};
		function view() { if (document.visibilityState === 'visible') { window.dfwTally('view'); } }
		view();
		document.addEventListener('visibilitychange', view);
		form.addEventListener('input', function () { window.dfwTally('start'); });
		if ('IntersectionObserver' in window) {
			new IntersectionObserver(function (x) { if (x[0].isIntersecting) { window.dfwTally('seen'); } }).observe(form.querySelector('input[type=tel]'));
		}
	})();
	</script>
	<?php
	return ob_get_clean();
}

/* ---------- Settings > DFW Crashpads ---------- */
function dfw_tally_report() {
	dfw_tally_install();
	global $wpdb;
	$since = $wpdb->get_var( 'SELECT MIN(day) FROM ' . dfw_tally_table() );
	echo '<h2>Where the application form loses people</h2>';
	if ( ! $since ) {
		echo '<p>Nothing counted yet. It starts with the next visit from someone who is not signed in here.</p>';
		return;
	}
	$spans = array( 7 => 'Last 7 days', 30 => 'Last 30 days', 90 => 'Last 90 days' );
	$sum   = array();
	$head  = '';
	foreach ( $spans as $d => $label ) {
		$from      = gmdate( 'Y-m-d', strtotime( current_time( 'Y-m-d' ) ) - ( $d - 1 ) * DAY_IN_SECONDS );
		$sum[ $d ] = wp_list_pluck( (array) $wpdb->get_results( $wpdb->prepare( 'SELECT step, SUM(n) AS n FROM ' . dfw_tally_table() . ' WHERE day >= %s GROUP BY step', $from ) ), 'n', 'step' );
		$head     .= '<th scope="col">' . esc_html( $label ) . '</th>';
	}
	echo '<p>Counting since ' . esc_html( mysql2date( 'M j, Y', $since ) ) . '. Percentages are out of page opens. With fewer than about 100, treat them as a hint and not a result. Visits and where people came from are in Google Analytics.</p>';
	echo '<table class="widefat striped" style="max-width:820px"><thead><tr><th style="width:40%"></th>' . $head . '</tr></thead><tbody>';
	foreach ( dfw_tally_steps() as $key => $label ) {
		echo '<tr><th scope="row">' . ( 'sent' === $key ? '<strong>' . esc_html( $label ) . '</strong>' : esc_html( $label ) ) . '</th>';
		foreach ( $spans as $d => $x ) {
			$n    = isset( $sum[ $d ][ $key ] ) ? (int) $sum[ $d ][ $key ] : 0;
			$base = isset( $sum[ $d ]['view'] ) ? (int) $sum[ $d ]['view'] : 0;
			echo '<td>' . esc_html( number_format( $n ) . ( $base && in_array( $key, array( 'seen', 'start', 'send', 'sent' ), true ) ? ' (' . round( 100 * $n / $base, 1 ) . '%)' : '' ) ) . '</td>';
		}
		echo '</tr>';
	}
	echo '</tbody></table>';
}
add_action( 'dfw_core_settings_top', 'dfw_tally_report' );
