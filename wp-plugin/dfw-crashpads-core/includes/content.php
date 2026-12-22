<?php
/**
 * DFW Crashpads Core: one-time page updates that come with a release.
 *
 * Runs once, the first time an admin page loads after the update. WordPress
 * keeps the earlier wording of every page it touches under Revisions, so any
 * change here can be undone from the page editor.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Prices typed into the guides and posts become live ones. */
function dfw_content_live_prices( $text ) {
	$bed = array( '$330' => 'top', '$380' => 'bottom', '$450' => 'semi', '$475' => 'private', '$525' => 'private' );
	foreach ( $bed as $typed => $key ) {
		$text = preg_replace( '/' . preg_quote( $typed, '/' ) . '(?![\d,.]*\d)/', '[dfw_price bed="' . $key . '"]', $text );
	}
	return preg_replace( '/Rated \d\.\d on Google from \d+ reviews/', 'Rated [dfw_rating]', $text );
}

function dfw_content_2_0() {
	// Needs theme 2.0: that is where [dfw_price] and friends live.
	// "At least", not "equal to": a later release must never run this one again
	// and write over the FAQ page.
	if ( version_compare( (string) get_option( 'dfw_content_rev', '0' ), '2.0', '>=' ) || ! function_exists( 'dfw_beds' ) || ! shortcode_exists( 'dfw_price' ) ) {
		return;
	}
	update_option( 'dfw_content_rev', '2.0' );
	$did = array();

	// 1. Guides and posts.
	$targets = array(
		'page' => array( 'crashpad-near-dfw-airport', 'crashpad-for-dfw-based-airline-crews', 'cold-bed-crashpad-guide' ),
		'post' => array( 'crashpad-vs-hotel-commuting-pilots', 'dfw-most-stressful-airport-commuting-pilots', 'crashpad-to-dfw-employee-lot-rideshare-train' ),
	);
	foreach ( $targets as $type => $slugs ) {
		foreach ( $slugs as $slug ) {
			$p = get_page_by_path( $slug, OBJECT, $type );
			if ( ! $p ) {
				continue;
			}
			$new = $p->post_content;
			if ( 'crashpad-vs-hotel-commuting-pilots' === $slug ) {
				// The table is worked out from live prices, and the reader can run their own numbers.
				$table = '/(<!-- wp:table[^>]*-->\s*)?<figure class="wp-block-table[^"]*">.*?<\/figure>(\s*<!-- \/wp:table -->)?/s';
				$new   = preg_replace( $table, "<!-- wp:shortcode -->\n[dfw_night_table]\n<!-- /wp:shortcode -->", $new, 1 );
				$new   = preg_replace( '/(<!-- wp:paragraph[^>]*-->\s*)?<p[^>]*>Example only, so plug in your own rate.*?<\/p>(\s*<!-- \/wp:paragraph -->)?/s', "<!-- wp:shortcode -->\n[dfw_calculator]\n<!-- /wp:shortcode -->", $new, 1 );
			}
			$new = dfw_content_live_prices( $new );
			if ( $new !== $p->post_content ) {
				wp_update_post( wp_slash( array( 'ID' => $p->ID, 'post_content' => $new ) ) );
				$did[] = $slug;
			}
		}
	}

	// 2. The FAQ page: questions that open, answers that match the agreement.
	$faq = get_page_by_path( 'faq' );
	if ( $faq ) {
		wp_update_post( wp_slash( array( 'ID' => $faq->ID, 'post_title' => 'Crashpad questions, answered', 'post_content' => dfw_content_faq() ) ) );
		$did[] = 'faq';
	}
	update_option( 'dfw_content_log', implode( ', ', $did ) . ' on ' . current_time( 'M j, Y g:i a' ) );
}
add_action( 'admin_init', 'dfw_content_2_0', 20 );

/**
 * 2.1: two lines that may be saved in the Customizer. Wording Chad has changed
 * himself is left alone; only the old standard text is replaced.
 */
function dfw_content_2_1() {
	if ( version_compare( (string) get_option( 'dfw_content_rev', '0' ), '2.0', '<' ) || version_compare( (string) get_option( 'dfw_content_rev', '0' ), '2.1', '>=' ) || ! function_exists( 'dfw_apply_block' ) ) {
		return;
	}
	update_option( 'dfw_content_rev', '2.1' );
	$old = array(
		'dfw_intro'        => 'A quiet, clean crashpad for commuting male airline pilots and crew. Every bed is a cold bed, made up before you arrive. Stay one month, then go month to month.',
		'dfw_desc_private' => 'Your own room and door. Best for reserve or long stays.',
	);
	foreach ( $old as $key => $text ) {
		if ( trim( (string) get_theme_mod( $key, '' ) ) === $text ) {
			remove_theme_mod( $key ); // The theme's new standard text shows instead.
		}
	}
}
add_action( 'admin_init', 'dfw_content_2_1', 21 );

/** 2.2: two new questions on the FAQ page, added in place so edits made in WordPress stay. */
function dfw_content_2_2() {
	$rev = (string) get_option( 'dfw_content_rev', '0' );
	if ( version_compare( $rev, '2.1', '<' ) || version_compare( $rev, '2.2', '>=' ) ) {
		return;
	}
	update_option( 'dfw_content_rev', '2.2' );
	$faq = get_page_by_path( 'faq' );
	if ( ! $faq ) {
		return;
	}
	$html = $faq->post_content;
	$full = dfw_content_faq();
	foreach ( array( 'Who runs it?' => 'Who can stay?', 'How many bathrooms are there?' => 'Who cleans?' ) as $new => $before ) {
		$start = "<!-- wp:details -->\n<details class=\"wp-block-details\"><summary>";
		$at    = strpos( $html, $start . $before );
		$from  = strpos( $full, $start . $new );
		if ( false !== strpos( $html, $new ) || false === $at || false === $from ) {
			continue;
		}
		$end   = strpos( $full, '<!-- /wp:details -->', $from ) + strlen( '<!-- /wp:details -->' );
		$html  = substr( $html, 0, $at ) . substr( $full, $from, $end - $from ) . "\n\n" . substr( $html, $at );
	}
	if ( $html !== $faq->post_content ) {
		wp_update_post( wp_slash( array( 'ID' => $faq->ID, 'post_content' => $html ) ) );
	}
}
add_action( 'admin_init', 'dfw_content_2_2', 22 );

/** The full FAQ, grouped, as Details blocks that can be edited in WordPress. */
function dfw_content_faq() {
	$groups = array(
		'The basics' => array(
			array( 'What is a crashpad?', 'Pilots can live anywhere as long as they get to their base before the first flight of a trip. That often means coming in the night before or staying a night after, and the airline usually does not pay for those nights. A crashpad is a house near the airport, shared by crew, where you keep a bed for exactly that.' ),
			array( 'What is a cold bed?', 'A bed that belongs to you for as long as you stay. Nobody else sleeps in it. Every bed here is a cold bed.' ),
			array( 'What is a hot bed?', 'A shared bed, usually first come, first served, so you may get a different one each time. We do not do hot beds.' ),
			array( 'Who runs it?', 'Chad, an airline captain. He owns the crashpad, runs it himself, and is the one who texts you back.' ),
			array( 'Who can stay?', 'Male airline pilots and crew who commute into DFW and keep a permanent home elsewhere. The crashpad is a second place to sleep, not a primary residence.' ),
			array( 'I am on reserve. Does that work?', 'Yes. Your bed is yours every night of the month. If you expect to be here most nights, ask about the semi-private and private rooms.' ),
		),
		'Cost and commitment' => array(
			array( 'What does it cost?', 'Top bunks start at [dfw_price bed="top"] a month, bottom bunks at [dfw_price bed="bottom"], semi-private at [dfw_price bed="semi"] and the private room at [dfw_price bed="private"]. Utilities, Wi-Fi, linens, weekly cleaning, laundry and parking are included.' ),
			array( 'How long do I have to stay?', 'One month to start, then month to month.' ),
			array( 'What is the reservation fee?', 'A $150 fee that holds your bed. You get it back when you move out, as long as you stayed at least one paid month and gave notice by the 15th of your last month. If you cancel before staying a month, we keep it.' ),
			array( 'How do I give notice?', 'Text or email us by the 15th of your last month. If your airline changes your base or schedule after the 15th, tell us within 48 hours of finding out and your notice still counts for that month.' ),
			array( 'What if I move in mid-month?', 'The first month can sometimes be prorated. Ask when we talk.' ),
			array( 'How do I pay?', 'Zelle, Apple Pay, Venmo, PayPal or Cash App. Rent is due on the 1st.' ),
		),
		'Getting there' => array(
			array( 'How far is it from the airport?', '7.5 miles, about 15 minutes outside of rush hour. You get the exact address once you are approved.' ),
			array( 'Can I keep a car there?', 'Yes. There is room for 7 cars at the house and more on the street.' ),
			array( 'How do people get to the terminal?', 'With an employee parking pass, drive to the South Employee lot. With a rideshare, use the Rental Car Center, which is usually cheaper because it avoids the airport tolls. Free shuttles run to the terminals from both.' ),
			array( 'How do I get in late at night?', 'You unlock the front door with an app on your phone, at any hour. Access is turned on before you move in.' ),
		),
		'Living in the house' => array(
			array( 'Do I bring bedding?', 'No. Your bed comes with a pillow, sheets, a blanket and a towel, made up before you arrive. You wash them during your stay.' ),
			array( 'Is there a kitchen?', 'A full one. You get your own pantry space and room in the fridge, and groceries are within walking distance.' ),
			array( 'How does laundry work?', 'The washer and dryer are free and first come, first served. Bring your own detergent. An iron and ironing board are there too.' ),
			array( 'How many bathrooms are there?', 'Two. On a typical night about four people are at the house, so about two to a bathroom.' ),
			array( 'Who cleans?', 'A professional crew cleans the kitchen, bathrooms and living areas every week. In between, everyone cleans up after themselves.' ),
			array( 'Is it quiet?', 'Quiet time is 9 PM to 9 AM, and people keep it down the rest of the day because someone is usually sleeping before an early report.' ),
			array( 'Can I have visitors?', 'In the shared areas, until quiet time. Nobody without an agreement can stay overnight, and bedrooms are off limits to visitors.' ),
			array( 'Can I smoke?', 'Not inside. The backyard is fine, but please take your butts with you.' ),
		),
	);
	$o = '';
	foreach ( $groups as $title => $list ) {
		$o .= "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">" . esc_html( $title ) . "</h2>\n<!-- /wp:heading -->\n\n";
		foreach ( $list as $q ) {
			$o .= "<!-- wp:details -->\n<details class=\"wp-block-details\"><summary>" . esc_html( $q[0] ) . "</summary><!-- wp:paragraph -->\n<p>" . $q[1] . "</p>\n<!-- /wp:paragraph --></details>\n<!-- /wp:details -->\n\n";
		}
	}
	return $o;
}
