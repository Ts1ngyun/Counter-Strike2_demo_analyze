// SPDX-License-Identifier: AGPL-3.0-only
use super::{container, VerificationSink, IO_BUFFER_CAPACITY};
use anyhow::{bail, ensure, Context as _, Result};
use source2_demo::error::ParserError;
use source2_demo::prelude::*;
use source2_demo::writer::{DemoRewriter, DemoWriter, RewriteInterests};
use std::fs::{File, OpenOptions};
use std::io::{BufReader, BufWriter};
use std::path::Path;

struct Sky {
    fields: Vec<(String, FieldValue)>,
    verify: bool,
    snapshots: usize,
}

impl DemoRewriter for Sky {
    fn interests(&self) -> RewriteInterests { RewriteInterests::ENTITY_FIELDS }

    fn should_rewrite_entity(&mut self, _: &Context, _: EntityEvents, e: &Entity) -> bool {
        e.class().name() == "CEnvSky"
    }

    fn replace_entity_field(&mut self, _: &Context, _: EntityEvents, _: &Entity, name: &str,
                            _: &FieldValue) -> Option<FieldValue> {
        if self.verify { return None; }
        self.fields.iter().find(|(key, _)| key == name).map(|(_, value)| value.clone())
    }

    fn additional_entity_fields(&mut self, ctx: &Context, event: EntityEvents, e: &Entity)
        -> Result<Vec<(String, FieldValue)>, ParserError> {
        if self.verify {
            for (name, expected) in &self.fields {
                if e.try_get_property(name) != Some(expected) {
                    return Err(ParserError::IoError(format!("sky field {name} differs at tick {}", ctx.tick())));
                }
            }
        }
        if event == EntityEvents::Created {
            self.snapshots += 1;
            if !self.verify { return Ok(self.fields.clone()); }
        }
        Ok(Vec::new())
    }
}

pub(super) fn run() -> Result<()> {
    let args: Vec<_> = std::env::args_os().skip(2).collect();
    ensure!(args.len() == 3, "expected input, new output and sky color or off");
    let input = Path::new(&args[0]);
    let output = Path::new(&args[1]);
    let value = args[2].to_str().context("invalid sky option")?;
    let fields = if value == "off" {
        vec![("m_bEnabled".into(), FieldValue::Boolean(false)), ("m_bStartDisabled".into(), FieldValue::Boolean(true))]
    } else {
        ensure!(value.len() == 6 && value.bytes().all(|b| b.is_ascii_hexdigit()), "expected RRGGBB");
        let rgb = u32::from_str_radix(value, 16)?;
        let rgba = (rgb >> 16) | (rgb & 0xff00) | ((rgb & 255) << 16) | 0xff000000;
        vec![("m_vTintColor".into(), FieldValue::Unsigned32(rgba))]
    };
    let read = |path| Ok::<_, std::io::Error>(BufReader::with_capacity(IO_BUFFER_CAPACITY, File::open(path)?));
    let source = read(input)?;
    let destination = OpenOptions::new().write(true).create_new(true).open(output)?;
    let mut writer = DemoWriter::from_reader(source, BufWriter::with_capacity(IO_BUFFER_CAPACITY, destination))?;
    let changed = writer.add_rewriter(Sky { fields: fields.clone(), verify: false, snapshots: 0 });
    writer.run()?;
    drop(writer);
    let count = changed.borrow().snapshots;
    if count == 0 { bail!("recording contains no writable CEnvSky snapshots"); }
    container::verify_header_indexes(output)?;
    let mut reader = DemoWriter::from_reader(read(output)?, VerificationSink::default())?;
    let checked = reader.add_rewriter(Sky { fields, verify: true, snapshots: 0 });
    reader.run()?;
    ensure!(checked.borrow().snapshots == count, "sky snapshot count changed");
    println!("{}", serde_json::json!({"sky_snapshots": count}));
    Ok(())
}
