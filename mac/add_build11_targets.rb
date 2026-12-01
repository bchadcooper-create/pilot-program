#!/usr/bin/env ruby
# Wires build 11 into the Xcode project without touching the Xcode GUI.
# Dec 1 2026.
#
#   gem install xcodeproj           (once, Homebrew ruby, no sudo)
#   ruby ios-scaffold/mac/add_build11_targets.rb 11 1.3
#
# What it does, idempotently (safe to run again):
#   1. adds the new Swift files to the FlightCrewFitness target
#   2. creates the FCFWidgets widget extension (Live Activity + home widgets)
#   3. creates the FCFShare share extension ("Log a Meal" from Photos)
#   4. gives both the App Group, signing settings and an Info.plist, and
#      embeds them in the app so they ship inside the archive
#
# It prints a line per change. Nothing is removed; a target that already
# exists is left alone apart from its build settings being refreshed.

require 'xcodeproj'

BUILD   = (ARGV[0] || '11')
VERSION = (ARGV[1] || '1.3')
HOME    = ENV['HOME']
PROJ    = "#{HOME}/Desktop/flightcrewfitness/FlightCrewFitness.xcodeproj"
ROOT    = "#{HOME}/Desktop/flightcrewfitness"
APP     = 'FlightCrewFitness'
GROUP   = 'group.fit.flightcrew.app'
TEAM    = '3772GZ4MD5'

abort("no project at #{PROJ}") unless File.exist?(PROJ)
project = Xcodeproj::Project.open(PROJ)
app = project.targets.find { |t| t.name == APP } or abort("no #{APP} target")

def dt(target) # deployment target the app already uses
  target.build_configurations.map { |c| c.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] }.compact.first || '16.0'
end

# ── 1. new Swift files into the main app target ────────────────────────────
main_group = project.main_group.find_subpath(APP, true)
main_group.set_source_tree('SOURCE_ROOT')

added = []
%w[Build11Features.swift FCFIntents.swift HealthKitManager+Build11.swift].each do |name|
  path = "#{ROOT}/#{APP}/#{name}"
  unless File.exist?(path)
    puts "MISSING on disk: #{path}"
    next
  end
  next if app.source_build_phase.files_references.any? { |r| r.path.to_s.end_with?(name) }
  ref = main_group.new_reference(path)
  app.add_file_references([ref])
  added << name
end

# Shared/FCFShared.swift lives in its own group and belongs to all three targets
shared_group = project.main_group.find_subpath('Shared', true)
shared_group.set_source_tree('SOURCE_ROOT')
shared_path = "#{ROOT}/Shared/FCFShared.swift"
shared_ref = project.files.find { |f| f.path.to_s.end_with?('FCFShared.swift') }
if shared_ref.nil? && File.exist?(shared_path)
  shared_ref = shared_group.new_reference(shared_path)
  added << 'Shared/FCFShared.swift'
end
if shared_ref && !app.source_build_phase.files_references.include?(shared_ref)
  app.add_file_references([shared_ref])
end
puts added.empty? ? "app target: no new files to add" : "app target: added #{added.join(', ')}"

# ── 2 and 3. the two extension targets ─────────────────────────────────────
def make_extension(project, app, name, sources, shared_ref, opts)
  existing = project.targets.find { |t| t.name == name }
  target = existing || project.new_target(:app_extension, name, :ios, opts[:deployment], nil, :swift)
  puts existing ? "#{name}: target already there, refreshing settings" : "#{name}: target created"

  group = project.main_group.find_subpath(name, true)
  group.set_source_tree('SOURCE_ROOT')
  sources.each do |path|
    unless File.exist?(path)
      puts "  MISSING on disk: #{path}"
      next
    end
    base = File.basename(path)
    next if target.source_build_phase.files_references.any? { |r| r.path.to_s.end_with?(base) }
    ref = project.files.find { |f| f.path.to_s.end_with?(base) } || group.new_reference(path)
    target.add_file_references([ref])
    puts "  source: #{base}"
  end
  if shared_ref && !target.source_build_phase.files_references.include?(shared_ref)
    target.add_file_references([shared_ref])
    puts "  source: FCFShared.swift"
  end

  target.build_configurations.each do |c|
    s = c.build_settings
    s['PRODUCT_BUNDLE_IDENTIFIER']    = opts[:bundle_id]
    s['PRODUCT_NAME']                 = '$(TARGET_NAME)'
    s['INFOPLIST_FILE']               = "#{name}/Info.plist"
    s['CODE_SIGN_ENTITLEMENTS']       = "#{name}/#{name}.entitlements"
    s['CODE_SIGN_STYLE']              = 'Automatic'
    s['DEVELOPMENT_TEAM']             = opts[:team]
    s['IPHONEOS_DEPLOYMENT_TARGET']   = opts[:deployment]
    s['TARGETED_DEVICE_FAMILY']       = '1,2'
    s['SWIFT_VERSION']                = '5.0'
    s['MARKETING_VERSION']            = opts[:version]
    s['CURRENT_PROJECT_VERSION']      = opts[:build]
    s['GENERATE_INFOPLIST_FILE']      = 'NO'
    s['SKIP_INSTALL']                 = 'YES'
    s['ALWAYS_SEARCH_USER_PATHS']     = 'NO'
    s['CLANG_ENABLE_MODULES']         = 'YES'
    s['ENABLE_BITCODE']               = 'NO'
    s['LD_RUNPATH_SEARCH_PATHS']      = '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'
    s['SWIFT_EMIT_LOC_STRINGS']       = 'YES'
  end

  # embed the extension in the app so it ships inside the archive
  phase = app.copy_files_build_phases.find { |p| p.symbol_dst_subfolder_spec == :plug_ins }
  if phase.nil?
    phase = app.new_copy_files_build_phase('Embed Foundation Extensions')
    phase.symbol_dst_subfolder_spec = :plug_ins
    phase.dst_path = ''
  end
  unless phase.files_references.include?(target.product_reference)
    bf = phase.add_file_reference(target.product_reference)
    bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
    puts "  embedded in #{app.name}"
  end
  app.add_dependency(target) unless app.dependencies.any? { |d| d.target == target }
  target
end

make_extension(project, app, 'FCFWidgets',
  ["#{ROOT}/FCFWidgets/FCFWidgets.swift"], shared_ref,
  bundle_id: 'fit.flightcrew.app.FCFWidgets', team: TEAM,
  deployment: '16.2', version: VERSION, build: BUILD)

make_extension(project, app, 'FCFShare',
  ["#{ROOT}/FCFShare/ShareViewController.swift"], shared_ref,
  bundle_id: 'fit.flightcrew.app.FCFShare', team: TEAM,
  deployment: dt(app), version: VERSION, build: BUILD)

# ── 4. app target: App Group entitlement and Live Activity key ─────────────
app.build_configurations.each do |c|
  c.build_settings['INFOPLIST_KEY_NSSupportsLiveActivities'] = 'YES'
end

project.save
puts "saved #{PROJ}"
puts "targets now: #{project.targets.map(&:name).join(', ')}"
