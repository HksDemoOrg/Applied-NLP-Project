% ============================================
% Jarvis Logic-LM — Toy Example (Step 5)
% ============================================
% This is the minimal proof-of-concept.
% One goal, one current state, a few rules → parameter delta output.
%
% To run:
%   1. Open terminal
%   2. swipl jarvis-toy-example.pl
%   3. Type the query at the bottom and press Enter
% ============================================


% --- VALID RANGES ---
range(eq,      highCut,  1000, 20000).
range(eq,      lowShelf, -12,  12).
range(reverb,  wet,      0.0,  1.0).
range(reverb,  decay,    0.1,  10.0).
range(channel, velocity, 0.0,  1.0).


% --- RULES (just "darker" for this toy example) ---
rule(darker, eq,      highCut,  decrease, 2000).
rule(darker, eq,      lowShelf, increase, 3).
rule(darker, reverb,  wet,      increase, 0.15).
rule(darker, reverb,  decay,    increase, 0.5).
rule(darker, channel, velocity, decrease, 0.1).


% --- CURRENT STATE (simulating getProjectState() output) ---
current_state(kick, eq,      highCut,  8000).
current_state(kick, eq,      lowShelf, 0).
current_state(kick, reverb,  wet,      0.1).
current_state(kick, reverb,  decay,    1.5).
current_state(kick, channel, velocity, 0.8).


% --- SOLVER ---

% Clamp a value between Min and Max
clamp(Value, Min, Max, Clamped) :-
    Clamped is max(Min, min(Max, Value)).

% Compute new value from current + direction + delta, then clamp
compute_value(increase,     Current, Delta, Effect, Param, Result) :-
    Raw is Current + Delta,
    range(Effect, Param, Min, Max),
    clamp(Raw, Min, Max, Result).

compute_value(decrease,     Current, Delta, Effect, Param, Result) :-
    Raw is Current - Delta,
    range(Effect, Param, Min, Max),
    clamp(Raw, Min, Max, Result).

compute_value(set_absolute, _,       Delta, Effect, Param, Result) :-
    range(Effect, Param, Min, Max),
    clamp(Delta, Min, Max, Result).

% Apply all rules for a descriptor on a channel
apply_rules(Descriptor, Channel, Modifications) :-
    findall(
        mod(Channel, Effect, Param, NewVal),
        (
            rule(Descriptor, Effect, Param, Direction, Delta),
            current_state(Channel, Effect, Param, Current),
            compute_value(Direction, Current, Delta, Effect, Param, NewVal)
        ),
        Modifications
    ).

% Pretty print each modification as a Jarvis API call
print_api_calls([]).
print_api_calls([mod(Channel, Effect, Param, Value) | Rest]) :-
    format("  ~w('~w', { ~w: ~w })~n", [Effect, Channel, Param, Value]),
    print_api_calls(Rest).

% Top-level: run the solver and print results
run(Descriptor, Channel) :-
    apply_rules(Descriptor, Channel, Mods),
    format("~nGoal: ~w on ~w~n", [Descriptor, Channel]),
    format("Generated API calls:~n"),
    print_api_calls(Mods),
    format("~nRaw modification list:~n~w~n~n", [Mods]).


% ============================================
% RUN THIS QUERY in the SWI-Prolog terminal:
%
%   ?- run(darker, kick).
%
% EXPECTED OUTPUT:
%
%   Goal: darker on kick
%   Generated API calls:
%     eq('kick', { highCut: 6000 })      % 8000 - 2000
%     eq('kick', { lowShelf: 3 })        % 0 + 3
%     reverb('kick', { wet: 0.25 })      % 0.1 + 0.15
%     reverb('kick', { decay: 2.0 })     % 1.5 + 0.5
%     channel('kick', { velocity: 0.7 }) % 0.8 - 0.1
% ============================================
