<?php get_header(); ?>
<div class="sheet">
	<div class="wrap reading">
		<?php while ( have_posts() ) : the_post(); ?>
			<article <?php post_class( 'entry' ); ?>>
				<h1><?php the_title(); ?></h1>
				<?php the_content(); ?>
			</article>
		<?php endwhile; ?>
		<?php if ( ! is_page( dfw_hidden_slugs() ) ) { echo dfw_closing(); } ?>
	</div>
</div>
<?php get_footer(); ?>
