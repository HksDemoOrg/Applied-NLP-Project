% ============================================
% Jarvis Descriptor Rules — Prolog Knowledge Base
% ============================================
% Rule format:
%   rule(Descriptor, Effect, Parameter, Direction, Delta).
%   Direction: increase | decrease | set_absolute
%   Delta: numeric value (relative) or target value (absolute)
%
% Current state format (asserted at runtime from getProjectState()):
%   current_state(Channel, Effect, Parameter, Value).
%
% Goal format (asserted by LLM translation):
%   goal(Descriptor, Channel).
%
% Valid ranges (for clamping after delta application):
%   range(Effect, Parameter, Min, Max).
% ============================================


% ============================================
% VALID RANGES — used for clamping
% ============================================

range(global,       bpm,       40,    300).
range(channel,      volume,    0,     100).
range(channel,      velocity,  0.0,   1.0).
range(channel,      swing,     0.0,   1.0).
range(eq,           highCut,   1000,  20000).
range(eq,           lowShelf,  -12,   12).
range(eq,           midGain,   -12,   12).
range(eq,           midFreq,   200,   8000).
range(compressor,   attack,    1,     100).
range(compressor,   release,   50,    500).
range(compressor,   ratio,     1,     20).
range(compressor,   threshold, -60,   0).
range(reverb,       wet,       0.0,   1.0).
range(reverb,       decay,     0.1,   10.0).
range(distortion,   amount,    0.0,   1.0).
range(saturation,   amount,    0.0,   1.0).
range(noise,        amount,    0.0,   1.0).


:- dynamic rule/5.


% ============================================
% TONAL DESCRIPTORS
% ============================================

% darker
rule(darker, eq,      highCut,  decrease,     2000).
rule(darker, eq,      lowShelf, increase,     3).
rule(darker, reverb,  wet,      increase,     0.15).
rule(darker, reverb,  decay,    increase,     0.5).
rule(darker, channel, velocity, decrease,     0.1).
% distortion/saturation handled separately — not in EQ/compressor/reverb

% brighter
rule(brighter, eq,      highCut,  increase,     3000).
rule(brighter, eq,      lowShelf, decrease,     2).
rule(brighter, eq,      midGain,  increase,     2).
rule(brighter, eq,      midFreq,  set_absolute, 6000).
rule(brighter, reverb,  wet,      decrease,     0.1).
rule(brighter, channel, velocity, increase,     0.1).

% shinier
rule(shinier, eq,         highCut,  increase,     4000).
rule(shinier, eq,         midGain,  increase,     3).
rule(shinier, eq,         midFreq,  set_absolute, 8000).
rule(shinier, compressor, attack,   decrease,     5).

% warmer
rule(warmer, eq,      highCut,  decrease,     1500).
rule(warmer, eq,      lowShelf, increase,     2).
rule(warmer, eq,      midGain,  increase,     1).
rule(warmer, eq,      midFreq,  set_absolute, 400).
rule(warmer, reverb,  wet,      decrease,     0.05).

% lighter
rule(lighter, eq,      highCut,  increase,     2000).
rule(lighter, eq,      lowShelf, decrease,     3).
rule(lighter, reverb,  wet,      increase,     0.1).
rule(lighter, reverb,  decay,    increase,     0.3).
rule(lighter, channel, velocity, increase,     0.1).


% ============================================
% DYNAMICS DESCRIPTORS
% ============================================

% punchier
% v0.9 demo bump: prior moves were too subtle to hear on a drum kit. Bigger
% ratio + mid boost + velocity push so "punchier" actually sounds punchier.
rule(punchier, compressor, attack,    decrease,     15).
rule(punchier, compressor, ratio,     increase,     5).
rule(punchier, compressor, threshold, increase,     8).
rule(punchier, eq,         midGain,   increase,     6).
rule(punchier, eq,         midFreq,   set_absolute, 2500).
rule(punchier, channel,    velocity,  increase,     0.2).

% softer
% v0.9 fix: previous attack/ratio moves read backward — faster attack +
% higher ratio = more punch, not softer. Now: slower attack lets transients
% pass through gently, lower ratio = less squashing.
rule(softer, compressor, attack,   increase,  15).
rule(softer, compressor, ratio,    decrease,  1).
rule(softer, eq,         highCut,  decrease,  1000).
rule(softer, channel,    velocity, decrease,  0.15).
rule(softer, reverb,     wet,      increase,  0.1).

% louder
rule(louder, channel, volume, increase, 15).

% quieter
rule(quieter, channel, volume, decrease, 15).


% ============================================
% TEXTURE DESCRIPTORS
% ============================================

% crispy
rule(crispy, eq,         highCut,  increase,     3000).
rule(crispy, eq,         midGain,  increase,     3).
rule(crispy, eq,         midFreq,  set_absolute, 8000).
rule(crispy, compressor, attack,   decrease,     8).
rule(crispy, compressor, ratio,    increase,     1).

% crunchy
% v0.9 demo: bumped midGain + ratio so the bite is audible from the back row.
rule(crunchy, eq,         midGain,  increase,     5).
rule(crunchy, eq,         midFreq,  set_absolute, 1500).
rule(crunchy, compressor, ratio,    increase,     4).

% distorted
% v0.9 demo: doubled ratio bump and lowered threshold harder — at default
% threshold -24 the prior delta barely squashed; now it pumps unmistakably.
rule(distorted, compressor, ratio,     increase, 6).
rule(distorted, compressor, threshold, decrease, 12).

% muddy
rule(muddy, eq,     midGain,  increase,     4).
rule(muddy, eq,     midFreq,  set_absolute, 300).
rule(muddy, eq,     highCut,  decrease,     3000).
rule(muddy, reverb, wet,      increase,     0.2).
rule(muddy, reverb, decay,    increase,     1.0).

% cleaner
rule(cleaner, eq,         midGain,  decrease,     3).
rule(cleaner, eq,         midFreq,  set_absolute, 300).
rule(cleaner, eq,         highCut,  increase,     2000).
rule(cleaner, reverb,     wet,      decrease,     0.15).
rule(cleaner, reverb,     decay,    decrease,     0.5).
rule(cleaner, compressor, ratio,    decrease,     1).

% noisy — noise/saturation exist in Jarvis types but have NO Tier-1 mapping:
% server.py's PROLOG_TO_PLUGIN / NON_PLUGIN_EFFECTS never emit setSaturation /
% setNoise, so a noise/saturation rule here would be silently dropped (same
% root as the parked "distorted → empty Mods" item). Reverb carries the
% audible texture change instead.
% v0.9 demo: bumped reverb push so the texture change is clearly audible.
rule(noisy, reverb, wet, increase, 0.3).

% crackling
rule(crackling, eq, highCut, decrease, 4000).


% ============================================
% SPACE DESCRIPTORS
% ============================================

% more_reverb
% v0.9 demo: doubled wet bump + decay bump. From a dry start, one cascade
% step now lands at wet≈0.4 — unmistakable hall vs the prior subtle 0.2.
rule(more_reverb, reverb, wet,   increase, 0.4).
rule(more_reverb, reverb, decay, increase, 2.0).

% drier
rule(drier, reverb, wet,   decrease, 0.2).
rule(drier, reverb, decay, decrease, 0.5).

% spacious
% v0.9 demo: bigger wet + longer decay so "more space" sounds like a hall.
rule(spacious, reverb, wet,     increase, 0.45).
rule(spacious, reverb, decay,   increase, 3.0).
rule(spacious, eq,     highCut, increase, 2000).

% tighter
rule(tighter, reverb,     wet,    decrease, 0.15).
rule(tighter, reverb,     decay,  decrease, 0.7).
rule(tighter, compressor, attack, decrease, 8).
rule(tighter, compressor, ratio,  increase, 1).


% ============================================
% PITCH / SPEED DESCRIPTORS
% ============================================

% slower
rule(slower, global, bpm, decrease, 10).

% quicker
rule(quicker, global, bpm, increase, 10).

% higher_pitch (approximated via EQ until pitch shifting added to API)
rule(higher_pitch, eq,      midGain,  increase,     3).
rule(higher_pitch, eq,      midFreq,  set_absolute, 4000).
rule(higher_pitch, eq,      lowShelf, decrease,     3).

% lower_pitch (approximated via EQ)
rule(lower_pitch, eq,      lowShelf, increase,  4).
rule(lower_pitch, eq,      highCut,  decrease,  2000).


% ============================================
% VIBE / ENERGY DESCRIPTORS
% ============================================

% boomy
rule(boomy, eq,         lowShelf, increase,     5).
rule(boomy, eq,         midGain,  increase,     2).
rule(boomy, eq,         midFreq,  set_absolute, 200).
rule(boomy, compressor, attack,   decrease,     5).
rule(boomy, compressor, ratio,    increase,     2).
rule(boomy, reverb,     decay,    increase,     0.5).

% murder
rule(murder, compressor, attack,    decrease,     10).
rule(murder, compressor, ratio,     increase,     4).
rule(murder, compressor, threshold, increase,     6).
rule(murder, eq,         highCut,   decrease,     3000).
rule(murder, eq,         lowShelf,  increase,     4).
rule(murder, eq,         midGain,   increase,     3).
rule(murder, eq,         midFreq,   set_absolute, 2000).
rule(murder, channel,    velocity,  increase,     0.2).


% ============================================
% GENRE DESCRIPTORS
% ============================================

% boom_bap
rule(boom_bap, compressor, attack,    decrease,     8).
rule(boom_bap, compressor, ratio,     increase,     3).
rule(boom_bap, eq,         midGain,   increase,     2).
rule(boom_bap, eq,         midFreq,   set_absolute, 2000).
rule(boom_bap, eq,         lowShelf,  increase,     3).
rule(boom_bap, reverb,     wet,       increase,     0.15).
rule(boom_bap, reverb,     decay,     increase,     0.8).
rule(boom_bap, channel,    swing,     set_absolute, 0.35).
rule(boom_bap, channel,    velocity,  increase,     0.1).
rule(boom_bap, global,     bpm,       set_absolute, 90).   % midpoint of 85-95 range

% lo_fi
rule(lo_fi, eq,      highCut,  decrease,  5000).
rule(lo_fi, eq,      lowShelf, increase,  2).
rule(lo_fi, channel, velocity, decrease,  0.15).
rule(lo_fi, reverb,  wet,      increase,  0.1).

% 808_sound
rule(sound_808, eq,         lowShelf,  increase,     6).
rule(sound_808, eq,         highCut,   decrease,     4000).
rule(sound_808, eq,         midGain,   decrease,     2).
rule(sound_808, eq,         midFreq,   set_absolute, 800).
rule(sound_808, compressor, attack,    increase,     20).
rule(sound_808, compressor, release,   increase,     100).
rule(sound_808, reverb,     decay,     increase,     2.0).
rule(sound_808, reverb,     wet,       increase,     0.05).


% ============================================
% REFERENCE-BASED DESCRIPTORS
% ============================================

% like_king_krule
rule(like_king_krule, eq,      highCut,  decrease,     4000).
rule(like_king_krule, eq,      lowShelf, increase,     2).
rule(like_king_krule, eq,      midGain,  increase,     2).
rule(like_king_krule, eq,      midFreq,  set_absolute, 500).
rule(like_king_krule, reverb,  wet,      increase,     0.25).
rule(like_king_krule, reverb,  decay,    increase,     2.0).
rule(like_king_krule, channel, velocity, decrease,     0.2).
rule(like_king_krule, channel, swing,    increase,     0.15).

% like_kanye (MBDTF-era default)
rule(like_kanye, compressor, attack,    decrease,     5).
rule(like_kanye, compressor, ratio,     increase,     3).
rule(like_kanye, eq,         midGain,   increase,     2).
rule(like_kanye, eq,         midFreq,   set_absolute, 3000).
rule(like_kanye, eq,         lowShelf,  increase,     3).
rule(like_kanye, reverb,     wet,       increase,     0.1).
rule(like_kanye, channel,    velocity,  increase,     0.1).

% like_timbaland
rule(like_timbaland, compressor, attack,    decrease,     10).
rule(like_timbaland, compressor, ratio,     increase,     3).
rule(like_timbaland, eq,         midGain,   increase,     3).
rule(like_timbaland, eq,         midFreq,   set_absolute, 2500).
rule(like_timbaland, eq,         lowShelf,  increase,     2).
rule(like_timbaland, channel,    swing,     increase,     0.25).
rule(like_timbaland, channel,    velocity,  increase,     0.15).

% like_pharrell
rule(like_pharrell, eq,         highCut,  increase,     3000).
rule(like_pharrell, eq,         midGain,  increase,     2).
rule(like_pharrell, eq,         midFreq,  set_absolute, 5000).
rule(like_pharrell, compressor, attack,   decrease,     5).
rule(like_pharrell, compressor, ratio,    increase,     2).
rule(like_pharrell, channel,    swing,    increase,     0.3).
rule(like_pharrell, channel,    velocity, increase,     0.1).
rule(like_pharrell, reverb,     wet,      decrease,     0.1).


% ============================================
% SOLVER — core inference
% ============================================
%
% apply_rules(+Descriptor, +Channel, +State, -Modifications)
% Finds all matching rules for a descriptor, computes new values
% from current state, clamps to valid ranges, returns modification list.
%
% Each Modification is: mod(Channel, Effect, Parameter, NewValue)

% Compute new value for a relative delta
compute_value(increase, Current, Delta, Clamped, Effect, Param) :-
    Raw is Current + Delta,
    range(Effect, Param, Min, Max),
    Clamped is max(Min, min(Max, Raw)).

compute_value(decrease, Current, Delta, Clamped, Effect, Param) :-
    Raw is Current - Delta,
    range(Effect, Param, Min, Max),
    Clamped is max(Min, min(Max, Raw)).

% set_absolute ignores current state — just clamps the target
compute_value(set_absolute, _Current, Target, Clamped, Effect, Param) :-
    range(Effect, Param, Min, Max),
    Clamped is max(Min, min(Max, Target)).

% apply_rules: collect all modifications for a descriptor on a channel
apply_rules(Descriptor, Channel, State, Modifications) :-
    findall(
        mod(Channel, Effect, Param, NewVal),
        (
            rule(Descriptor, Effect, Param, Direction, Delta),
            get_current(State, Channel, Effect, Param, Current),
            compute_value(Direction, Current, Delta, NewVal, Effect, Param)
        ),
        Modifications
    ).

% get_current: look up a parameter from the state dict
% In practice this will be called with a Prolog dict or asserted facts.
% Stub below — replace with actual state lookup when integrating.
get_current(State, Channel, Effect, Param, Value) :-
    current_state(Channel, Effect, Param, Value).  % asserted from JSON at runtime


% ============================================
% EXAMPLE QUERY
% ============================================
%
% To run: assert current state from getProjectState(), then query:
%
%   ?- apply_rules(darker, kick, _, Mods), print(Mods).
%
% Example with asserted state:
%
%   :- assertz(current_state(kick, eq, highCut,          8000)).
%   :- assertz(current_state(kick, eq, lowShelf,         0)).
%   :- assertz(current_state(kick, reverb, wet,          0.1)).
%   :- assertz(current_state(kick, reverb, decay,        1.5)).
%   :- assertz(current_state(kick, channel, velocity,    0.8)).
%
%   ?- apply_rules(darker, kick, _, Mods).
%
%   Mods = [
%     mod(kick, eq,      highCut,  6000),   % 8000 - 2000, clamped to [1000,20000]
%     mod(kick, eq,      lowShelf, 3),       % 0 + 3,    clamped to [-12,12]
%     mod(kick, reverb,  wet,      0.25),    % 0.1 + 0.15, clamped to [0,1]
%     mod(kick, reverb,  decay,    2.0),     % 1.5 + 0.5,  clamped to [0.1,10]
%     mod(kick, channel, velocity, 0.7)      % 0.8 - 0.1,  clamped to [0,1]
%   ]
%
% These modifications map directly to Jarvis API calls:
%   setEQ('kick', { highCut: 6000, lowShelf: 3 })
%   setReverb('kick', { wet: 0.25, decay: 2.0 })
%   setVelocity('kick', 0.7)
