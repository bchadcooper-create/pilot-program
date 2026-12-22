</main>
<?php $home = is_front_page() ? '' : home_url( '/' ); ?>
<footer class="site-footer">
	<div class="wrap">
		<div class="foot-about">
			<?php echo dfw_logo( 'span' ); ?>
			<p><?php esc_html_e( 'Crew housing 7.5 miles from DFW Airport.', 'dfw-crashpads' ); ?></p>
		</div>
		<nav class="foot-col" aria-label="<?php esc_attr_e( 'The house', 'dfw-crashpads' ); ?>">
			<h2><?php esc_html_e( 'The house', 'dfw-crashpads' ); ?></h2>
			<a href="<?php echo esc_url( $home . '#rooms' ); ?>"><?php esc_html_e( 'Beds and prices', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#included' ); ?>"><?php esc_html_e( "What's included", 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#photos' ); ?>"><?php esc_html_e( 'Photos', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#cost' ); ?>"><?php esc_html_e( 'Crashpad or hotel calculator', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#apply' ); ?>"><?php esc_html_e( 'Apply for a bed', 'dfw-crashpads' ); ?></a>
		</nav>
		<nav class="foot-col" aria-label="<?php esc_attr_e( 'Guides', 'dfw-crashpads' ); ?>">
			<h2><?php esc_html_e( 'Guides', 'dfw-crashpads' ); ?></h2>
			<?php foreach ( array_merge( dfw_guides(), dfw_recent_posts( 3 ) ) as $p ) : ?>
				<a href="<?php echo esc_url( get_permalink( $p ) ); ?>"><?php echo esc_html( get_the_title( $p ) ); ?></a>
			<?php endforeach; ?>
			<a href="<?php echo esc_url( home_url( '/blog/' ) ); ?>"><?php esc_html_e( 'All posts', 'dfw-crashpads' ); ?></a>
		</nav>
		<div class="foot-col" id="contact">
			<h2><?php esc_html_e( 'Contact', 'dfw-crashpads' ); ?></h2>
			<?php echo dfw_contact_link( 'tel', sprintf( __( 'Call or text %s', 'dfw-crashpads' ), dfw_phone_display() ) ); ?>
			<?php echo dfw_contact_link( 'mail' ); ?>
			<?php if ( dfw_mod( 'dfw_facebook' ) ) : ?>
				<a href="<?php echo esc_url( dfw_mod( 'dfw_facebook' ) ); ?>" rel="noopener"><?php esc_html_e( 'Facebook', 'dfw-crashpads' ); ?></a>
			<?php endif; ?>
			<?php if ( dfw_mod( 'dfw_google_url' ) ) : ?>
				<a href="<?php echo esc_url( dfw_mod( 'dfw_google_url' ) ); ?>" rel="noopener"><?php esc_html_e( 'Google reviews', 'dfw-crashpads' ); ?></a>
			<?php endif; ?>
		</div>
	</div>
</footer>
<?php if ( ! is_page( array( 'thank-you', 'apply-thank-you' ) ) ) : ?>
<nav class="sticky-bar" aria-label="<?php esc_attr_e( 'Quick contact', 'dfw-crashpads' ); ?>">
	<?php echo dfw_contact_link( 'sms', __( 'Text us', 'dfw-crashpads' ), 'btn btn-line' ); ?>
	<a class="btn btn-go" href="<?php echo esc_url( $home . '#apply' ); ?>"><?php esc_html_e( 'Apply for a bed', 'dfw-crashpads' ); ?></a>
</nav>
<?php endif; ?>
<?php wp_footer(); ?>
</body>
</html>
