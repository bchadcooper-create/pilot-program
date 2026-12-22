<?php get_header(); ?>
<div class="sheet">
	<div class="wrap reading">
		<h1><?php esc_html_e( 'That page has moved or never existed', 'dfw-crashpads' ); ?></h1>
		<p class="lead"><?php esc_html_e( 'You probably want one of these.', 'dfw-crashpads' ); ?></p>
		<section class="next">
			<a href="<?php echo esc_url( home_url( '/#rooms' ) ); ?>"><?php esc_html_e( 'Beds and prices', 'dfw-crashpads' ); ?></a>
			<?php foreach ( dfw_guides() as $p ) : ?>
				<a href="<?php echo esc_url( get_permalink( $p ) ); ?>"><?php echo esc_html( get_the_title( $p ) ); ?></a>
			<?php endforeach; ?>
		</section>
		<?php echo dfw_closing(); ?>
	</div>
</div>
<?php get_footer(); ?>
