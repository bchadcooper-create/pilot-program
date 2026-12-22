<?php
/**
 * Homepage.
 *
 * @package DFW_Crashpads
 */

get_header();

$beds   = dfw_beds();
$open   = dfw_open_beds();
$full   = array_diff_key( $beds, $open );
$fee    = (int) dfw_mod( 'dfw_fee' );
$rating = dfw_google_rating();
$count  = dfw_google_count();
$gurl   = dfw_mod( 'dfw_google_url' );
?>

<section class="hero" id="top">
	<div class="wrap">
		<div class="hero-copy">
			<h1><?php echo esc_html( str_replace( '7.5 miles', "7.5\u{00A0}miles", dfw_mod( 'dfw_h1' ) ) ); ?></h1>
			<p class="intro"><?php echo esc_html( dfw_mod( 'dfw_intro' ) ); ?></p>
			<div class="actions">
				<a class="btn btn-go" href="#apply"><?php esc_html_e( 'Apply for a bed', 'dfw-crashpads' ); ?></a>
				<?php echo dfw_contact_link( 'sms', __( 'Text us', 'dfw-crashpads' ), 'btn btn-line' ); ?>
			</div>
			<?php if ( $count > 0 ) : ?>
				<p class="rating"><?php echo dfw_stars(); ?> <?php if ( $gurl ) : ?><a href="<?php echo esc_url( $gurl ); ?>" rel="noopener"><?php endif; ?><strong><?php echo esc_html( $rating ); ?></strong> <?php printf( esc_html__( 'on Google from %d reviews', 'dfw-crashpads' ), $count ); ?><?php echo $gurl ? '</a>' : ''; ?></p>
			<?php endif; ?>
		</div>
		<div class="hero-scene">
			<?php echo dfw_img( 'dfw_hero_image', 'living-kitchen.jpg', __( 'Kitchen and living room at the crashpad', 'dfw-crashpads' ), array( 'priority' => true, 'width' => 1000, 'height' => 750, 'sizes' => DFW_HERO_SIZES ) ); ?>
			<?php echo dfw_sign_array(); ?>
		</div>
	</div>
</section>

<section class="section white" id="rooms">
	<div class="wrap">
		<h2><?php esc_html_e( 'Beds and prices', 'dfw-crashpads' ); ?></h2>
		<p class="lead"><?php printf( esc_html__( 'Prices are per month with everything included. A $%d reservation fee holds your bed, and you get it back when you leave with proper notice.', 'dfw-crashpads' ), $fee ); ?></p>
		<?php if ( $open ) : ?>
		<div class="beds beds-<?php echo count( $open ); ?>">
			<?php foreach ( $open as $b ) : ?>
			<article class="bed" id="bed-<?php echo esc_attr( $b['key'] ); ?>">
				<?php if ( $b['img'] ) { echo dfw_picture( $b['img'], $b['alt'], array( 'width' => $b['w'], 'height' => $b['h'], 'sizes' => DFW_ROOM_SIZES ) ); } ?>
				<div class="bed-text">
					<div class="bed-head">
						<h3><?php echo esc_html( $b['name'] ); ?></h3>
						<span class="status status-<?php echo esc_attr( $b['status'] ); ?>"><?php echo esc_html( dfw_status_label( $b ) ); ?></span>
					</div>
					<p class="bed-price"><strong>$<?php echo (int) $b['price']; ?></strong> <?php esc_html_e( 'a month and up', 'dfw-crashpads' ); ?></p>
					<p><?php echo esc_html( $b['desc'] ); ?></p>
					<a class="btn btn-go" href="#apply" data-pick="<?php echo esc_attr( $b['name'] ); ?>"><?php printf( esc_html__( 'Apply for a %s', 'dfw-crashpads' ), esc_html( strtolower( $b['name'] ) ) ); ?></a>
				</div>
			</article>
			<?php endforeach; ?>
		</div>
		<?php endif; ?>
		<?php if ( $full ) : ?>
		<h3 class="full-title"><?php esc_html_e( 'Full right now, with a waitlist', 'dfw-crashpads' ); ?></h3>
		<ul class="full">
			<?php foreach ( $full as $b ) : ?>
			<li id="bed-<?php echo esc_attr( $b['key'] ); ?>">
				<?php if ( $b['img'] ) { echo dfw_picture( $b['img'], $b['alt'], array( 'width' => $b['w'], 'height' => $b['h'], 'sizes' => '120px' ) ); } ?>
				<div>
					<strong class="full-name"><?php echo esc_html( $b['name'] ); ?>, $<?php echo (int) $b['price']; ?></strong>
					<p><?php echo esc_html( $b['desc'] ); ?></p>
				</div>
				<a class="btn btn-line" href="#apply" data-pick="<?php echo esc_attr( $b['name'] ); ?>"><?php esc_html_e( 'Join the waitlist', 'dfw-crashpads' ); ?></a>
			</li>
			<?php endforeach; ?>
		</ul>
		<?php endif; ?>
	</div>
</section>

<section class="section" id="included">
	<div class="wrap">
		<h2><?php esc_html_e( 'Included in every price', 'dfw-crashpads' ); ?></h2>
		<dl class="included">
			<?php foreach ( dfw_included() as $i ) : ?>
			<div><dt><?php echo esc_html( $i[0] ); ?></dt><dd><?php echo esc_html( $i[1] ); ?></dd></div>
			<?php endforeach; ?>
		</dl>
	</div>
</section>

<section class="section white" id="photos">
	<div class="wrap">
		<h2><?php esc_html_e( 'Around the house', 'dfw-crashpads' ); ?></h2>
	</div>
	<div class="photos" data-photos tabindex="0" role="group" aria-label="<?php esc_attr_e( 'Photos of the house', 'dfw-crashpads' ); ?>">
		<?php foreach ( dfw_photos() as $p ) : $src = get_template_directory_uri() . '/assets/img/' . $p[0]; ?>
		<a class="photo <?php echo esc_attr( $p[4] ); ?>" href="<?php echo esc_url( $src ); ?>"><?php echo dfw_picture( $src, $p[3], array( 'width' => $p[1], 'height' => $p[2], 'sizes' => DFW_GALLERY_SIZES ) ); ?></a>
		<?php endforeach; ?>
	</div>
</section>

<section class="section black" id="cost">
	<div class="wrap cost">
		<div>
			<h2><?php esc_html_e( 'Crashpad or hotel?', 'dfw-crashpads' ); ?></h2>
			<p><?php esc_html_e( 'Put in your own nights and your own hotel rate. If you only stay once or twice a month, a hotel is probably the better deal, and this will tell you so.', 'dfw-crashpads' ); ?></p>
		</div>
		<?php echo dfw_calculator(); ?>
	</div>
</section>

<section class="section" id="reviews">
	<div class="wrap">
		<h2><?php esc_html_e( 'From crew who stayed here', 'dfw-crashpads' ); ?></h2>
		<div class="reviews">
			<?php for ( $i = 1; $i <= 3; $i++ ) : ?>
				<?php $text = dfw_mod( 'dfw_review_' . $i . '_text' ); if ( ! $text ) { continue; } ?>
				<figure>
					<blockquote><?php echo esc_html( $text ); ?></blockquote>
					<figcaption><?php echo esc_html( dfw_mod( 'dfw_review_' . $i . '_name' ) ); ?></figcaption>
				</figure>
			<?php endfor; ?>
		</div>
		<?php if ( $gurl ) : ?>
			<p class="more"><a href="<?php echo esc_url( $gurl ); ?>" rel="noopener"><?php printf( esc_html__( 'Read all %d reviews on Google', 'dfw-crashpads' ), $count ); ?></a></p>
		<?php endif; ?>
	</div>
</section>

<section class="section white" id="faq">
	<div class="wrap split">
		<div>
			<h2><?php esc_html_e( 'Quick answers', 'dfw-crashpads' ); ?></h2>
			<p><a href="<?php echo esc_url( home_url( '/faq/' ) ); ?>"><?php esc_html_e( 'See the full FAQ', 'dfw-crashpads' ); ?></a></p>
		</div>
		<div class="faq">
			<?php foreach ( dfw_faq_short() as $q ) : ?>
			<details><summary><?php echo esc_html( $q[0] ); ?></summary><p><?php echo esc_html( $q[1] ); ?></p></details>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="section apply" id="apply">
	<div class="wrap split">
		<div>
			<h2><?php esc_html_e( 'Apply for a bed', 'dfw-crashpads' ); ?></h2>
			<ol class="steps">
				<li><strong><?php esc_html_e( 'Send this form.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'Your name and number are enough.', 'dfw-crashpads' ); ?></li>
				<li><strong><?php esc_html_e( 'Take a short call.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'We text you within a day to set a time.', 'dfw-crashpads' ); ?></li>
				<li><strong><?php esc_html_e( 'Sign online.', 'dfw-crashpads' ); ?></strong> <?php printf( esc_html__( 'The $%d reservation fee holds your bed.', 'dfw-crashpads' ), $fee ); ?></li>
				<li><strong><?php esc_html_e( 'Move in.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'Your phone opens the door and your bed is made.', 'dfw-crashpads' ); ?></li>
			</ol>
			<p class="who"><?php echo esc_html( dfw_mod( 'dfw_who_for' ) ); ?></p>
			<p><?php esc_html_e( 'Rather talk first?', 'dfw-crashpads' ); ?> <?php echo dfw_contact_link( 'tel', sprintf( __( 'Call or text %s', 'dfw-crashpads' ), dfw_phone_display() ) ); ?></p>
		</div>
		<div class="form-panel">
			<?php
			if ( shortcode_exists( 'dfw_application_form' ) ) {
				echo do_shortcode( '[dfw_application_form]' );
			} else {
				echo '<p>' . esc_html__( 'To apply,', 'dfw-crashpads' ) . ' ' . dfw_contact_link( 'tel', sprintf( __( 'call or text %s', 'dfw-crashpads' ), dfw_phone_display() ) ) . '.</p>';
			}
			?>
		</div>
	</div>
</section>

<?php get_footer(); ?>
